import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { apiClient } from '../../../shared';

interface ContactDto {
  id: string;
  name: string;
  relation: string | null;
  priority: number;
  active: boolean;
  phone_number: string | null;
  phone_masked?: string | null;
  sms_ready: boolean;
}

interface SmsStatusDto {
  provider: string;
  configured: boolean;
  transport_mode: string;
  demo_mode: boolean;
}

interface CodewordStatusDto {
  configured: boolean;
  updated_at: number | null;
}

export function TrustedCirclePage() {
  const { t } = useTranslation('call');

  const [contacts, setContacts] = useState<ContactDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [relation, setRelation] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [savingContact, setSavingContact] = useState(false);
  const [quickSetupMsg, setQuickSetupMsg] = useState(false);
  const [contactError, setContactError] = useState<string | null>(null);
  const [smsStatus, setSmsStatus] = useState<SmsStatusDto | null>(null);

  const [codewordConfigured, setCodewordConfigured] = useState(false);
  const [codewordInput, setCodewordInput] = useState('');
  const [showCodeword, setShowCodeword] = useState(false);
  const [codewordSavedMsg, setCodewordSavedMsg] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [cList, cwStatus, sStatus] = await Promise.all([
        apiClient.get<ContactDto[]>('/api/core/contacts'),
        apiClient.get<CodewordStatusDto>('/api/core/codeword/status'),
        apiClient.get<SmsStatusDto>('/api/core/sms/status').catch(() => null),
      ]);
      setContacts(cList);
      setCodewordConfigured(cwStatus.configured);
      if (sStatus) setSmsStatus(sStatus);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleAddContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !phoneNumber.trim()) return;
    setSavingContact(true);
    setContactError(null);
    try {
      await apiClient.post<ContactDto>('/api/core/contacts', {
        name: name.trim(),
        relation: relation.trim() || null,
        priority: contacts.length,
        phone_number: phoneNumber.trim(),
      });
      setName('');
      setRelation('');
      setPhoneNumber('');
      await loadAll();
    } catch (err) {
      setContactError(err instanceof Error ? err.message : 'Enter a valid mobile number (e.g. +919876543210).');
    } finally {
      setSavingContact(false);
    }
  };

  const handleAddSampleMember = async () => {
    setSavingContact(true);
    setContactError(null);
    try {
      await apiClient.post<ContactDto>('/api/core/contacts', {
        name: 'Rohan',
        relation: 'Son',
        priority: 0,
        phone_number: '+919876543210',
      });
      if (!codewordConfigured) {
        await apiClient.post('/api/core/codeword', { codeword: 'mango-42' });
        setCodewordConfigured(true);
      }
      setQuickSetupMsg(true);
      await loadAll();
    } catch (err) {
      setContactError(err instanceof Error ? err.message : 'Unable to add sample member.');
    } finally {
      setSavingContact(false);
    }
  };

  const handleDelete = async (id: string) => {
    await apiClient.del(`/api/core/contacts/${encodeURIComponent(id)}`);
    await loadAll();
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= contacts.length) return;
    const current = contacts[index];
    const swapWith = contacts[targetIdx];
    await Promise.all([
      fetch(`/api/core/contacts/${encodeURIComponent(current.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ priority: targetIdx }),
      }),
      fetch(`/api/core/contacts/${encodeURIComponent(swapWith.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ priority: index }),
      }),
    ]);
    await loadAll();
  };

  const handleSaveCodeword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (codewordInput.trim().length < 2) return;
    await apiClient.post('/api/core/codeword', { codeword: codewordInput.trim() });
    setCodewordInput('');
    setCodewordConfigured(true);
    setCodewordSavedMsg(true);
    window.setTimeout(() => setCodewordSavedMsg(false), 3000);
  };

  return (
    <div className="w-full max-w-4xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-tv-navy">{t('circle.title')}</h1>
          <p className="text-sm font-medium text-slate-600">{t('circle.subtitle')}</p>
        </div>
        {smsStatus?.demo_mode && (
          <Link
            to="/family"
            className="inline-flex min-h-[44px] items-center rounded-xl border border-tv-border bg-tv-card px-4 py-2 text-sm font-bold text-tv-navy hover:bg-tv-soft"
          >
            {t('circle.openSimulator')} &rsaquo;
          </Link>
        )}
      </div>

      {/* Clear 3-Step Guide Banner */}
      <div className="rounded-2xl border border-[#00A6A6]/35 bg-[#F0FAFA] px-4 py-3.5 text-sm font-semibold text-tv-navy">
        {t('circle.threeStepGuide')}
      </div>

      {/* Family Code Word Card (write-only) */}
      <section className="tv-card rounded-2xl border border-tv-border bg-tv-card p-5 shadow-card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-extrabold text-tv-navy">{t('circle.codewordTitle')}</h2>
            <p className="text-sm text-slate-600">{t('circle.codewordSub')}</p>
          </div>
          <span
            className={`rounded-full px-3.5 py-1 text-xs font-bold ${
              codewordConfigured
                ? 'bg-[#EAF4EA] text-tv-green border border-[#CBE5CB]'
                : 'bg-amber-50 text-amber-900 border border-tv-amber/60'
            }`}
          >
            {codewordConfigured ? t('circle.codewordSet') : t('circle.codewordNotSet')}
          </span>
        </div>

        <form onSubmit={handleSaveCodeword} className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <input
              type={showCodeword ? 'text' : 'password'}
              value={codewordInput}
              onChange={(e) => setCodewordInput(e.target.value)}
              placeholder={t('circle.codewordPlaceholder')}
              minLength={2}
              autoComplete="new-password"
              className="min-h-[48px] w-full rounded-xl border border-tv-border bg-white pl-4 pr-11 py-2.5 text-base font-medium text-tv-navy focus:border-tv-teal focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowCodeword((v) => !v)}
              aria-label={showCodeword ? t('actions.hide') : t('actions.show')}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-500 hover:bg-tv-soft"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-5 w-5" aria-hidden="true">
                <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
                <circle cx="12" cy="12" r="3" />
              </svg>
            </button>
          </div>
          <button
            type="submit"
            disabled={codewordInput.trim().length < 2}
            className="min-h-[48px] shrink-0 rounded-xl bg-tv-teal px-5 py-2.5 text-sm font-extrabold text-white transition hover:bg-tv-teal-dark disabled:opacity-50"
          >
            {t('circle.saveCodeword')}
          </button>
        </form>
        {codewordSavedMsg && (
          <p className="text-sm font-bold text-tv-green">{t('circle.codewordSavedNotice')}</p>
        )}
      </section>

      {/* Trusted Circle Contacts + Quick Setup + Add Form */}
      <section className="tv-card rounded-2xl border border-tv-border bg-tv-card p-5 shadow-card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-extrabold text-tv-navy">{t('circle.contactsTitle')}</h2>
          {smsStatus && (
            <span
              className={`rounded-full border px-3 py-1 text-xs font-bold ${
                smsStatus.configured
                  ? 'border-[#CBE5CB] bg-[#EAF4EA] text-tv-green'
                  : 'border-tv-amber/60 bg-amber-50 text-amber-900'
              }`}
            >
              SMS: {smsStatus.provider}
              {smsStatus.configured ? ' (configured)' : smsStatus.demo_mode ? ' (demo simulator)' : ' (unconfigured)'}
            </span>
          )}
        </div>

        {!loading && contacts.length === 0 && (
          <div className="rounded-2xl border border-[#00A6A6]/40 bg-[#FFFBF5] p-4 space-y-3">
            <p className="text-sm font-semibold text-tv-navy">{t('circle.quickSetupHint')}</p>
            <button
              type="button"
              disabled={savingContact}
              onClick={() => void handleAddSampleMember()}
              className="min-h-[52px] w-full rounded-xl bg-gradient-to-r from-[#009999] to-[#007A82] px-5 py-3 text-base font-extrabold text-white shadow-sm transition hover:opacity-95 disabled:opacity-50 sm:w-auto"
            >
              + {t('circle.addSampleMember')}
            </button>
          </div>
        )}

        {quickSetupMsg && (
          <div className="rounded-xl border border-[#CBE5CB] bg-[#EAF4EA] px-4 py-3 text-sm font-bold text-tv-green">
            {t('circle.quickSetupDone')}
          </div>
        )}

        {contactError && (
          <div
            data-testid="circle-error-banner"
            className="rounded-xl border border-tv-red/40 bg-[#FFF1EE] px-4 py-3 text-sm font-bold text-tv-red"
          >
            {contactError}
          </div>
        )}

        <form onSubmit={handleAddContact} className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <input
            type="text"
            data-testid="contact-name-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('circle.namePlaceholder')}
            required
            className="min-h-[48px] rounded-xl border border-tv-border bg-white px-4 py-2 text-base text-tv-navy focus:border-tv-teal focus:outline-none sm:col-span-3"
          />
          <input
            type="text"
            data-testid="contact-relation-input"
            value={relation}
            onChange={(e) => setRelation(e.target.value)}
            placeholder={t('circle.relationPlaceholder')}
            className="min-h-[48px] rounded-xl border border-tv-border bg-white px-4 py-2 text-base text-tv-navy focus:border-tv-teal focus:outline-none sm:col-span-3"
          />
          <input
            type="tel"
            data-testid="contact-phone-input"
            value={phoneNumber}
            onChange={(e) => setPhoneNumber(e.target.value)}
            placeholder={t('circle.phonePlaceholder')}
            required
            className="min-h-[48px] rounded-xl border border-tv-border bg-white px-4 py-2 text-base text-tv-navy focus:border-tv-teal focus:outline-none sm:col-span-4"
          />
          <button
            type="submit"
            data-testid="add-contact-btn"
            disabled={savingContact || !name.trim() || !phoneNumber.trim()}
            className="min-h-[48px] rounded-xl bg-tv-teal px-4 py-2 text-sm font-extrabold text-white transition hover:bg-tv-teal-dark disabled:opacity-50 sm:col-span-2"
          >
            + {t('sidebar.addMember')}
          </button>
        </form>

        {loading ? (
          <p className="text-sm text-slate-600">{t('actions.loading')}</p>
        ) : contacts.length === 0 ? (
          <p className="rounded-xl bg-tv-soft/60 p-4 text-sm text-slate-600">
            {t('sidebar.noContacts')}
          </p>
        ) : (
          <ul className="space-y-3">
            {contacts.map((contact, idx) => (
              <li
                key={contact.id}
                className="rounded-2xl border border-tv-border bg-white p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-tv-soft text-sm font-extrabold text-tv-navy">
                      #{idx + 1}
                    </span>
                    <div>
                      <p className="text-base font-extrabold text-tv-navy">
                        {contact.name}
                        {contact.relation ? ` (${contact.relation})` : ''}
                      </p>
                      <p
                        className={`text-xs font-bold ${
                          contact.sms_ready ? 'text-tv-green' : 'text-amber-700'
                        }`}
                      >
                        {contact.sms_ready
                          ? `${t('sidebar.onSms')}${contact.phone_masked ? ` · ${contact.phone_masked}` : ''}`
                          : t('sidebar.invitePending')}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => void handleMove(idx, -1)}
                      aria-label={t('circle.moveUp')}
                      className="min-h-[44px] rounded-xl border border-tv-border px-3 py-2 text-xs font-bold text-tv-navy disabled:opacity-40"
                    >
                      &uarr;
                    </button>
                    <button
                      type="button"
                      disabled={idx === contacts.length - 1}
                      onClick={() => void handleMove(idx, 1)}
                      aria-label={t('circle.moveDown')}
                      className="min-h-[44px] rounded-xl border border-tv-border px-3 py-2 text-xs font-bold text-tv-navy disabled:opacity-40"
                    >
                      &darr;
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(contact.id)}
                      className="min-h-[44px] rounded-xl border border-[#FAD4CC] px-3 py-2 text-xs font-bold text-tv-red hover:bg-[#FFF1EE]"
                    >
                      {t('actions.remove')}
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
