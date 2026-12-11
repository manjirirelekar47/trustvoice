import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiClient, useElderMode } from '../../shared';
import { useCallStore } from './callStore';

interface SmsStatusInfo {
  transport_mode: string;
  provider: string;
  configured: boolean;
  demo_mode: boolean;
}

export function CirclePage() {
  const { t } = useTranslation('call');
  const { elderMode } = useElderMode();
  const {
    contacts,
    codewordConfigured,
    syncCircleFromBackend,
    addContact,
    removeContact,
    saveCodeword,
  } = useCallStore();

  const [name, setName] = useState('');
  const [relation, setRelation] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [contactError, setContactError] = useState<string | null>(null);
  const [newCodeword, setNewCodeword] = useState('');
  const [codeSaved, setCodeSaved] = useState(false);
  const [smsStatus, setSmsStatus] = useState<SmsStatusInfo | null>(null);

  useEffect(() => {
    void syncCircleFromBackend();
    void (async () => {
      try {
        const st = await apiClient.get<SmsStatusInfo>('/api/core/sms/status');
        setSmsStatus(st);
      } catch {
        // ignore
      }
    })();
  }, [syncCircleFromBackend]);

  const handleAddContact = async () => {
    if (!name.trim() || !phoneNumber.trim()) return;
    setContactError(null);
    try {
      await addContact({
        name: name.trim(),
        relation: relation.trim() || 'Family',
        handle: phoneNumber.trim(),
      });
      setName('');
      setRelation('');
      setPhoneNumber('');
    } catch (err) {
      setContactError(err instanceof Error ? err.message : 'Invalid mobile number');
    }
  };

  const handleSaveCode = async () => {
    if (!newCodeword.trim()) return;
    await saveCodeword(newCodeword);
    setNewCodeword('');
    setCodeSaved(true);
    window.setTimeout(() => setCodeSaved(false), 3000);
  };

  const bodyCls = elderMode ? 'text-base leading-relaxed' : 'text-sm';
  const metaCls = elderMode ? 'text-base' : 'text-xs';

  const statusPillText = smsStatus
    ? smsStatus.configured
      ? `SMS Ready (${smsStatus.provider})`
      : smsStatus.demo_mode
        ? t('circle.localNote')
        : `SMS Provider Unconfigured (${smsStatus.provider})`
    : t('circle.localNote');

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="tv-card rounded-3xl border border-[#E5E7EB] bg-white p-5 shadow-sm space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className={elderMode ? 'text-2xl font-extrabold text-[#0C2D57]' : 'text-xl font-extrabold text-[#0C2D57]'}>
            {t('circle.title')}
          </h1>
          <span className={`rounded-full bg-[#DFF7F4] px-3 py-1 font-semibold text-[#0C2D57] ${metaCls}`}>
            {statusPillText}
          </span>
        </div>
        <p className={`${bodyCls} text-[#0C2D57]/80`}>{t('circle.subtitle')}</p>
      </div>

      {/* Contacts List */}
      <section className="tv-card space-y-3 rounded-3xl border border-[#E5E7EB] bg-white p-5 shadow-sm">
        <h2 className={elderMode ? 'text-xl font-bold text-[#0C2D57]' : 'text-lg font-bold text-[#0C2D57]'}>
          {t('circle.contactsTitle')}
        </h2>

        <div className="space-y-3">
          {contacts.map((c) => (
            <div
              key={c.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E5E7EB] bg-[#FFFDF8] p-4"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#DFF7F4] font-extrabold text-[#007B72]">
                  {c.name.slice(0, 2).toUpperCase()}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className={`font-bold text-[#0C2D57] ${elderMode ? 'text-lg' : 'text-base'}`}>
                      {c.name}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 font-bold ${
                        c.verified
                          ? 'bg-[#E8F6EE] text-[#1E7A4B]'
                          : 'bg-amber-100 text-amber-900'
                      } ${metaCls}`}
                    >
                      {c.verified ? t('circle.verifiedPill') : 'No SMS number'}
                    </span>
                  </div>
                  <div className={`${metaCls} text-[#0C2D57]/75`}>
                    {c.relation} · {c.handle}
                  </div>
                </div>
              </div>

              {contacts.length > 1 ? (
                <button
                  type="button"
                  onClick={() => void removeContact(c.id)}
                  className={`rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 font-semibold text-[#E53935] hover:bg-red-50 ${
                    elderMode ? 'text-base min-h-[48px]' : 'text-xs'
                  }`}
                >
                  {t('circle.removeBtn')}
                </button>
              ) : null}
            </div>
          ))}
        </div>
      </section>

      {/* Add Family Member */}
      <section className="tv-card space-y-3 rounded-3xl border border-[#E5E7EB] bg-white p-5 shadow-sm">
        <h2 className={elderMode ? 'text-xl font-bold text-[#0C2D57]' : 'text-lg font-bold text-[#0C2D57]'}>
          {t('circle.addTitle')}
        </h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <input
            type="text"
            data-testid="contact-name-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('circle.namePlaceholder')}
            className={`rounded-xl border border-[#E5E7EB] bg-[#FFFDF8] px-3.5 py-2.5 font-medium text-[#0C2D57] ${
              elderMode ? 'text-base min-h-[52px]' : 'text-sm'
            }`}
          />
          <input
            type="text"
            data-testid="contact-relation-input"
            value={relation}
            onChange={(e) => setRelation(e.target.value)}
            placeholder={t('circle.relationPlaceholder')}
            className={`rounded-xl border border-[#E5E7EB] bg-[#FFFDF8] px-3.5 py-2.5 font-medium text-[#0C2D57] ${
              elderMode ? 'text-base min-h-[52px]' : 'text-sm'
            }`}
          />
          <input
            type="tel"
            data-testid="contact-phone-input"
            value={phoneNumber}
            onChange={(e) => setPhoneNumber(e.target.value)}
            placeholder={t('circle.phonePlaceholder')}
            className={`rounded-xl border border-[#E5E7EB] bg-[#FFFDF8] px-3.5 py-2.5 font-medium text-[#0C2D57] ${
              elderMode ? 'text-base min-h-[52px]' : 'text-sm'
            }`}
          />
        </div>
        {contactError && (
          <div className="rounded-xl border border-[#E53935]/40 bg-[#FEE2E2] px-3.5 py-2 text-sm font-semibold text-[#991B1B]">
            {contactError}
          </div>
        )}
        <button
          type="button"
          data-testid="add-contact-btn"
          onClick={() => void handleAddContact()}
          className={`rounded-xl bg-[#00A99D] px-5 py-2.5 font-bold text-white hover:bg-[#008F84] ${
            elderMode ? 'text-base min-h-[52px]' : 'text-sm'
          }`}
        >
          {t('circle.addBtn')}
        </button>
      </section>

      {/* Family Secret Code Word */}
      <section className="tv-card space-y-3 rounded-3xl border border-[#E5E7EB] bg-white p-5 shadow-sm">
        <h2 className={elderMode ? 'text-xl font-bold text-[#0C2D57]' : 'text-lg font-bold text-[#0C2D57]'}>
          {t('circle.codewordTitle')}
        </h2>
        <p className={`${metaCls} text-[#0C2D57]/75`}>
          {t('circle.codewordDesc')} {codewordConfigured ? '(Configured on server)' : ''}
        </p>
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <input
            type="password"
            value={newCodeword}
            onChange={(e) => setNewCodeword(e.target.value)}
            placeholder={t('circle.codewordPlaceholder')}
            className={`flex-1 rounded-xl border border-[#E5E7EB] bg-[#FFFDF8] px-4 py-2.5 font-medium text-[#0C2D57] ${
              elderMode ? 'text-base min-h-[52px]' : 'text-sm'
            }`}
          />
          <button
            type="button"
            onClick={() => void handleSaveCode()}
            className={`rounded-xl bg-[#0C2D57] px-5 py-2.5 font-bold text-white hover:bg-[#092040] ${
              elderMode ? 'text-base min-h-[52px]' : 'text-sm'
            }`}
          >
            {t('circle.saveCodewordBtn')}
          </button>
        </div>
        {codeSaved ? (
          <div className={`rounded-xl bg-[#E8F6EE] p-3 font-bold text-[#1E7A4B] ${bodyCls}`}>
            ✓ {t('circle.codewordSaved')}
          </div>
        ) : null}
      </section>
    </div>
  );
}
