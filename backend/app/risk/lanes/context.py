"""Lane C: NetworkX caller/entity/time context analysis (SP)."""

from __future__ import annotations

import re
from datetime import datetime

import networkx as nx

from app.risk.taxonomy_loader import load_taxonomy
from app.shared.interfaces import LaneScore, SessionMeta

_INDIAN_MOBILE_RE = re.compile(r"^(?:\+91|91|0)?[6-9]\d{9}$")
_HIDDEN_LABELS = {"", "unknown", "private", "blocked", "anonymous", "hidden", "withheld", "no caller id"}

# Optional default demo trusted contacts (can be overridden per instance)
DEFAULT_TRUSTED_NUMBERS = {
    "+919820011223",
    "+919811122334",
}


class ContextLane:
    """Builds a NetworkX entity-relationship graph to score caller context risks."""

    def __init__(self, trusted_numbers: set[str] | None = None) -> None:
        taxonomy = load_taxonomy()
        self._ctx_weights: dict[str, float] = {
            k: float(v) for k, v in taxonomy["context"].items()
        }
        self._trusted_numbers = {self._normalize_number(n) for n in (trusted_numbers or DEFAULT_TRUSTED_NUMBERS)}

    @staticmethod
    def _normalize_number(number: str | None) -> str:
        if not number:
            return ""
        cleaned = re.sub(r"[\s\-()]+", "", number.strip())
        return cleaned.lower()

    @staticmethod
    def _is_odd_hour(local_time: str | None) -> bool:
        if not local_time:
            return False
        try:
            dt = datetime.fromisoformat(local_time.replace("Z", "+00:00"))
            return dt.hour >= 22 or dt.hour < 6
        except ValueError:
            return False

    def _classify_number(self, caller_number: str | None) -> list[str]:
        if caller_number is None:
            return []
        norm = self._normalize_number(caller_number)
        if norm in _HIDDEN_LABELS:
            return ["hidden_or_intl"]
        if norm in self._trusted_numbers:
            return []
        # International prefix (starts with + and not +91)
        if norm.startswith("+") and not norm.startswith("+91"):
            return ["hidden_or_intl", "unknown_number"]
        if _INDIAN_MOBILE_RE.match(norm):
            return ["unknown_number"]
        # Shortcodes / VoIP / non-standard numbers
        return ["hidden_or_intl", "unknown_number"]

    def build_context_graph(
        self,
        session_id: str,
        meta: SessionMeta,
        active_cues: set[str],
        explicit_flags: list[str] | None = None,
    ) -> tuple[nx.DiGraph, list[str]]:
        """Construct NetworkX DiGraph linking session, caller, time, and risk factor nodes."""
        graph = nx.DiGraph()
        session_node = f"session:{session_id}"
        caller_node = f"caller:{meta.caller_number or 'missing'}"
        time_node = f"time:{meta.local_time or 'missing'}"

        graph.add_node(session_node, kind="session")
        graph.add_node(caller_node, kind="caller")
        graph.add_node(time_node, kind="time")
        graph.add_edge(caller_node, session_node, relation="calls", weight=0.0)
        graph.add_edge(time_node, session_node, relation="occurred_at", weight=0.0)

        flags: list[str] = []
        if explicit_flags is not None:
            for f in explicit_flags:
                if f in self._ctx_weights and f not in flags:
                    flags.append(f)
        else:
            for f in self._classify_number(meta.caller_number):
                if f not in flags:
                    flags.append(f)
            if self._is_odd_hour(meta.local_time):
                flags.append("odd_hour")

        # Cross-signal graph inference: unknown/hidden caller claiming to be family -> known_person_new_number
        if "family_claim" in active_cues and (
            "unknown_number" in flags or "hidden_or_intl" in flags
        ):
            if "known_person_new_number" not in flags:
                flags.append("known_person_new_number")

        for flag in flags:
            risk_node = f"risk:{flag}"
            w = self._ctx_weights.get(flag, 0.0)
            graph.add_node(risk_node, kind="risk_factor", weight=w)
            source = time_node if flag == "odd_hour" else caller_node
            graph.add_edge(source, risk_node, relation="triggers", weight=w)
            graph.add_edge(risk_node, session_node, relation="contributes_risk", weight=w)

        return graph, flags

    def analyze(
        self,
        session_id: str,
        meta: SessionMeta,
        active_cues: set[str] | None = None,
        explicit_flags: list[str] | None = None,
    ) -> tuple[LaneScore, list[str], nx.DiGraph]:
        """Score context risk using NetworkX graph edges and taxonomy context weights."""
        cues = active_cues or set()
        graph, flags = self.build_context_graph(
            session_id=session_id,
            meta=meta,
            active_cues=cues,
            explicit_flags=explicit_flags,
        )

        session_node = f"session:{session_id}"
        in_weights = [
            float(data.get("weight", 0.0))
            for _, _, data in graph.in_edges(session_node, data=True)
            if data.get("relation") == "contributes_risk"
        ]
        # Bounded noisy-OR style combination over graph risk edges
        survival = 1.0
        for w in in_weights:
            survival *= 1.0 - max(0.0, min(1.0, w))
        score = round(max(0.0, min(1.0, 1.0 - survival)), 4)

        if explicit_flags is not None:
            reliability = 1.0
        elif meta.caller_number and meta.local_time:
            reliability = 1.0
        elif meta.caller_number or meta.local_time:
            reliability = 0.70
        else:
            reliability = 0.30

        return LaneScore(score=score, reliability=reliability), flags, graph
