"""SMS Trusted Circle transport supporting Twilio and India SMS gateways (Fast2SMS, MSG91, Webhook)."""

from __future__ import annotations

import logging
from collections.abc import Callable
from typing import Any

import httpx
from sqlalchemy import update as sa_update
from sqlmodel import Session

from app.core.models import CoreCallback
from app.core.security import (
    create_callback_token,
    mask_phone_number,
    normalize_phone_number,
)
from app.shared.config import settings
from app.shared.db import engine
from app.shared.interfaces import Contact

logger = logging.getLogger("trustvoice.core.sms")

PROMPT_TEXT = "Is someone asking your family for money or OTP in your name?"


class SMSTransport:
    """Trusted Circle CircleTransport dispatching single-use verification links over SMS."""

    def __init__(
        self,
        *,
        provider: str | None = None,
        public_base_url: str | None = None,
        session_factory: Callable[[], Session] | None = None,
        ttl_seconds: int | None = None,
        http_client: httpx.AsyncClient | None = None,
        twilio_account_sid: str | None = None,
        twilio_auth_token: str | None = None,
        twilio_from_number: str | None = None,
        sms_api_key: str | None = None,
        sms_sender_id: str | None = None,
        sms_template_id: str | None = None,
        sms_webhook_url: str | None = None,
    ) -> None:
        self._provider = (settings.TV_SMS_PROVIDER if provider is None else provider).strip().lower()
        self._public_base_url = (
            settings.TV_PUBLIC_BASE_URL if public_base_url is None else public_base_url
        ).strip().rstrip("/")
        self._session_factory = session_factory or (lambda: Session(engine))
        self._ttl_seconds = settings.circle_timeout_s if ttl_seconds is None else ttl_seconds
        self._http_client = http_client

        self._twilio_sid = (settings.TWILIO_ACCOUNT_SID if twilio_account_sid is None else twilio_account_sid).strip()
        self._twilio_token = (settings.TWILIO_AUTH_TOKEN if twilio_auth_token is None else twilio_auth_token).strip()
        self._twilio_from = (settings.TWILIO_FROM_NUMBER if twilio_from_number is None else twilio_from_number).strip()
        self._api_key = (settings.SMS_API_KEY if sms_api_key is None else sms_api_key).strip()
        self._sender_id = (settings.SMS_SENDER_ID if sms_sender_id is None else sms_sender_id).strip() or "TRSTVC"
        self._template_id = (settings.SMS_TEMPLATE_ID if sms_template_id is None else sms_template_id).strip()
        self._webhook_url = (settings.SMS_WEBHOOK_URL if sms_webhook_url is None else sms_webhook_url).strip()

    @property
    def provider(self) -> str:
        return self._provider

    def is_configured(self) -> bool:
        """Return True when required env credentials for the configured SMS provider exist."""
        if self._provider == "twilio":
            return bool(self._twilio_sid and self._twilio_token and self._twilio_from)
        if self._provider == "fast2sms":
            return bool(self._api_key)
        if self._provider == "msg91":
            return bool(self._api_key and self._template_id)
        if self._provider == "webhook":
            return bool(self._webhook_url)
        return False

    def build_verify_url(self, token: str) -> str:
        """Build the mobile verification URL embedded in the SMS."""
        return f"{self._public_base_url}/circle-verify/{token}"

    async def _post(
        self,
        url: str,
        *,
        headers: dict[str, str] | None = None,
        data: dict[str, Any] | None = None,
        json_body: dict[str, Any] | None = None,
        auth: tuple[str, str] | None = None,
    ) -> httpx.Response:
        if self._http_client is not None:
            return await self._http_client.post(
                url,
                headers=headers,
                data=data,
                json=json_body,
                auth=auth,
                timeout=8.0,
            )
        async with httpx.AsyncClient(timeout=8.0) as client:
            return await client.post(
                url,
                headers=headers,
                data=data,
                json=json_body,
                auth=auth,
            )

    async def _dispatch_sms(
        self,
        *,
        to_number: str,
        message: str,
        verify_url: str,
        hold_id: str,
        contact_id: str,
    ) -> None:
        if self._provider == "twilio":
            url = f"https://api.twilio.com/2010-04-01/Accounts/{self._twilio_sid}/Messages.json"
            resp = await self._post(
                url,
                data={"To": to_number, "From": self._twilio_from, "Body": message},
                auth=(self._twilio_sid, self._twilio_token),
            )
            if resp.status_code not in {200, 201}:
                raise RuntimeError(f"Twilio HTTP {resp.status_code}: {resp.text[:200]}")
            return

        if self._provider == "fast2sms":
            digits_10 = to_number[-10:] if to_number.startswith("+91") and len(to_number) == 13 else to_number.lstrip("+")
            payload: dict[str, Any] = {
                "route": "dlt" if self._template_id else "q",
                "message": verify_url if self._template_id else message,
                "numbers": digits_10,
                "flash": 0,
            }
            if self._template_id:
                payload["sender_id"] = self._sender_id
                payload["variables_values"] = verify_url
                payload["template_id"] = self._template_id
            resp = await self._post(
                "https://www.fast2sms.com/dev/bulkV2",
                headers={"authorization": self._api_key, "Content-Type": "application/json"},
                json_body=payload,
            )
            if resp.status_code >= 400:
                raise RuntimeError(f"Fast2SMS HTTP {resp.status_code}: {resp.text[:200]}")
            body = resp.json()
            if not body.get("return", False):
                raise RuntimeError(f"Fast2SMS rejected SMS: {body.get('message', body)}")
            return

        if self._provider == "msg91":
            mobiles = to_number.lstrip("+")
            payload = {
                "template_id": self._template_id,
                "sender": self._sender_id,
                "short_url": "0",
                "mobiles": mobiles,
                "var1": verify_url,
            }
            resp = await self._post(
                "https://control.msg91.com/api/v5/flow/",
                headers={"authkey": self._api_key, "Content-Type": "application/json"},
                json_body=payload,
            )
            if resp.status_code >= 400:
                raise RuntimeError(f"MSG91 HTTP {resp.status_code}: {resp.text[:200]}")
            body = resp.json()
            if str(body.get("type", "")).lower() != "success":
                raise RuntimeError(f"MSG91 rejected SMS: {body.get('message', body)}")
            return

        if self._provider == "webhook":
            headers = {"Content-Type": "application/json"}
            if self._api_key:
                headers["Authorization"] = f"Bearer {self._api_key}"
            resp = await self._post(
                self._webhook_url,
                headers=headers,
                json_body={
                    "to": to_number,
                    "sender": self._sender_id,
                    "message": message,
                    "verify_url": verify_url,
                    "hold_id": hold_id,
                    "contact_id": contact_id,
                },
            )
            if resp.status_code >= 400:
                raise RuntimeError(f"SMS webhook HTTP {resp.status_code}: {resp.text[:200]}")
            return

        raise RuntimeError(f"Unsupported SMS provider: {self._provider}")

    async def send_prompt(self, hold_id: str, contact: Contact, text_key: str) -> None:
        """Create a single-use verification link token and send it via configured SMS provider."""
        _ = text_key
        if not self.is_configured():
            raise RuntimeError(f"SMS provider '{self._provider}' credentials are not configured")

        normalized_phone = normalize_phone_number(contact.phone_number)
        if not normalized_phone:
            raise ValueError(f"Contact {contact.name} has no valid mobile number")

        with self._session_factory() as db:
            link_token = create_callback_token(
                db,
                hold_id=hold_id,
                contact_id=contact.id,
                action="link",
                ttl_seconds=self._ttl_seconds,
            )

        verify_url = self.build_verify_url(link_token)
        message = (
            f"TrustVoice Safety Alert: Urgent call verification needed for your family. "
            f"Tap to confirm: {verify_url} (valid {self._ttl_seconds}s, single-use)"
        )

        try:
            await self._dispatch_sms(
                to_number=normalized_phone,
                message=message,
                verify_url=verify_url,
                hold_id=hold_id,
                contact_id=contact.id,
            )
            logger.info(
                "Sent verification SMS via %s to %s for hold=%s",
                self._provider,
                mask_phone_number(normalized_phone),
                hold_id,
            )
        except Exception:
            # Invalidate un-delivered token so dead link can never be used
            with self._session_factory() as db:
                db.exec(
                    sa_update(CoreCallback)
                    .where(CoreCallback.token == link_token)
                    .values(used=1)
                )
                db.commit()
            raise


def resolve_contact_idx(manager: Any, hold_id: str, contact_id: str) -> int | None:
    """Resolve current contact index for `contact_id` inside `HoldManager` metadata."""
    meta = getattr(manager, "_meta", {}).get(hold_id)
    if not meta:
        return None
    for idx, item in enumerate(meta.get("contacts", [])):
        if item.get("id") == contact_id:
            return idx
    return None
