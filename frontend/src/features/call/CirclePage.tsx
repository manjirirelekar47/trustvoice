import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useElderMode } from '../../shared';
import { useCallStore } from './callStore';

export function CirclePage() {
  const { t } = useTranslation('call');
  const { elderMode } = useElderMode();
  const {
    contacts,
    codewordConfigured,
    refreshCodewordStatus,
    addContact,
    removeContact,
    updateContactReply,
    saveCodeword,
  } = useCallStore();

  const [name, setName] = useState('');
  const [relation, setRelation] = useState('');
  const [handle, setHandle] = useState('');
  const [contactError, setContactError] = useState<string | null>(null);
  const [newCodeword, setNewCodeword] = useState('');
  const [codeSaved, setCodeSaved] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [savingCode, setSavingCode] = useState(false);

  useEffect(() => {
    void refreshCodewordStatus();
  }, [refreshCodewordStatus]);

  const handleAddContact = () => {
    if (!name.trim() || !handle.trim()) {
      setContactError(t('circle.contactIncompleteError'));
      return;
    }
    setContactError(null);
    addContact({
      name: name.trim(),
      relation: relation.trim() || 'Family',
      handle: handle.trim(),
    });
    setName('');
    setRelation('');
    setHandle('');
  };

  const handleSaveCode = async () => {
    const trimmed = newCodeword.trim();
    if (trimmed.length < 3) {
      setCodeError(t('circle.codewordMinLengthError'));
      return;
    }
    setCodeError(null);
    setSavingCode(true);
    try {
      await saveCodeword(trimmed);
      setNewCodeword('');
      setCodeSaved(true);
      window.setTimeout(() => setCodeSaved(false), 3000);
    } finally {
      setSavingCode(false);
    }
  };

  const handlePing = (id: string) => {
    updateContactReply(id, 'waiting');
  };

  const bodyCls = elderMode ? 'text-base leading-relaxed' : 'text-sm';
  const metaCls = elderMode ? 'text-base' : 'text-xs';

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="tv-card space-y-2 rounded-3xl border border-[#E5E7EB] bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className={elderMode ? 'text-2xl font-extrabold text-[#0C2D57]' : 'text-xl font-extrabold text-[#0C2D57]'}>
            {t('circle.title')}
          </h1>
          <span className={`rounded-full bg-[#DFF7F4] px-3 py-1 font-semibold text-[#0C2D57] ${metaCls}`}>
            {t('circle.localNote')}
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
                    <span className={`rounded-full bg-[#E8F6EE] px-2.5 py-0.5 font-bold text-[#1E7A4B] ${metaCls}`}>
                      {t('circle.verifiedPill')}
                    </span>
                  </div>
                  <div className={`${metaCls} text-[#0C2D57]/75`}>
                    {c.relation} · {c.handle}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {c.lastReply === 'waiting' ? (
                  <>
                    <span className={`rounded-xl bg-[#FEF3C7] px-3 py-2 font-semibold text-[#92400E] ${metaCls}`}>
                      {t('circle.pingWaiting')}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateContactReply(c.id, 'yes')}
                      className={`rounded-xl bg-[#1E7A4B] px-3 py-2 font-bold text-white hover:bg-[#16603B] ${metaCls}`}
                    >
                      {t('circle.pingSimYes')}
                    </button>
                    <button
                      type="button"
                      onClick={() => updateContactReply(c.id, 'no')}
                      className={`rounded-xl bg-[#E53935] px-3 py-2 font-bold text-white hover:bg-[#C62828] ${metaCls}`}
                    >
                      {t('circle.pingSimNo')}
                    </button>
                  </>
                ) : c.lastReply === 'yes' ? (
                  <span className={`rounded-xl bg-[#E8F6EE] px-3 py-2 font-bold text-[#1E7A4B] ${metaCls}`}>
                    ✓ {t('circle.pingConfirmed')}
                  </span>
                ) : c.lastReply === 'no' ? (
                  <span className={`rounded-xl bg-[#FEE2E2] px-3 py-2 font-bold text-[#991B1B] ${metaCls}`}>
                    ✕ {t('circle.pingAlert')}
                  </span>
                ) : null}

                {c.lastReply !== 'waiting' ? (
                  <button
                    type="button"
                    onClick={() => handlePing(c.id)}
                    className={`rounded-xl bg-[#00A99D] px-3.5 py-2 font-bold text-white hover:bg-[#008F84] ${
                      elderMode ? 'text-base min-h-[48px]' : 'text-xs sm:text-sm'
                    }`}
                  >
                    {t('circle.pingBtn')}
                  </button>
                ) : null}

                {contacts.length > 1 ? (
                  <button
                    type="button"
                    onClick={() => removeContact(c.id)}
                    className={`rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 font-semibold text-[#E53935] hover:bg-red-50 ${
                      elderMode ? 'text-base min-h-[48px]' : 'text-xs'
                    }`}
                  >
                    {t('circle.removeBtn')}
                  </button>
                ) : null}
              </div>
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
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (contactError) setContactError(null);
            }}
            placeholder={t('circle.namePlaceholder')}
            className={`rounded-xl border border-[#E5E7EB] bg-[#FFFDF8] px-3.5 py-2.5 font-medium text-[#0C2D57] ${
              elderMode ? 'text-base min-h-[52px]' : 'text-sm'
            }`}
          />
          <input
            type="text"
            value={relation}
            onChange={(e) => setRelation(e.target.value)}
            placeholder={t('circle.relationPlaceholder')}
            className={`rounded-xl border border-[#E5E7EB] bg-[#FFFDF8] px-3.5 py-2.5 font-medium text-[#0C2D57] ${
              elderMode ? 'text-base min-h-[52px]' : 'text-sm'
            }`}
          />
          <input
            type="text"
            value={handle}
            onChange={(e) => {
              setHandle(e.target.value);
              if (contactError) setContactError(null);
            }}
            placeholder={t('circle.phonePlaceholder')}
            className={`rounded-xl border border-[#E5E7EB] bg-[#FFFDF8] px-3.5 py-2.5 font-medium text-[#0C2D57] ${
              elderMode ? 'text-base min-h-[52px]' : 'text-sm'
            }`}
          />
        </div>
        {contactError ? (
          <div className={`rounded-xl border border-[#E53935]/40 bg-[#FEE2E2] p-3 font-semibold text-[#991B1B] ${bodyCls}`}>
            {contactError}
          </div>
        ) : null}
        <button
          type="button"
          onClick={handleAddContact}
          className={`rounded-xl bg-[#00A99D] px-5 py-2.5 font-bold text-white hover:bg-[#008F84] ${
            elderMode ? 'text-base min-h-[52px]' : 'text-sm'
          }`}
        >
          {t('circle.addBtn')}
        </button>
      </section>

      {/* Family Secret Code Word (server-side salted scrypt) */}
      <section className="tv-card space-y-3 rounded-3xl border border-[#E5E7EB] bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className={elderMode ? 'text-xl font-bold text-[#0C2D57]' : 'text-lg font-bold text-[#0C2D57]'}>
            {t('circle.codewordTitle')}
          </h2>
          <span
            className={`rounded-full px-3 py-1 font-bold ${
              codewordConfigured
                ? 'bg-[#E8F6EE] text-[#1E7A4B]'
                : 'bg-[#FEF3C7] text-[#92400E]'
            } ${metaCls}`}
          >
            {codewordConfigured ? t('circle.codewordActiveBadge') : t('circle.codewordUnsetBadge')}
          </span>
        </div>
        <p className={`${metaCls} text-[#0C2D57]/75`}>{t('circle.codewordDesc')}</p>
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <input
            type="password"
            autoComplete="new-password"
            value={newCodeword}
            onChange={(e) => {
              setNewCodeword(e.target.value);
              if (codeError) setCodeError(null);
            }}
            placeholder={t('circle.codewordPlaceholder')}
            className={`flex-1 rounded-xl border border-[#E5E7EB] bg-[#FFFDF8] px-4 py-2.5 font-medium text-[#0C2D57] ${
              elderMode ? 'text-base min-h-[52px]' : 'text-sm'
            }`}
          />
          <button
            type="button"
            disabled={savingCode}
            onClick={() => void handleSaveCode()}
            className={`rounded-xl bg-[#0C2D57] px-5 py-2.5 font-bold text-white hover:bg-[#092040] disabled:opacity-50 ${
              elderMode ? 'text-base min-h-[52px]' : 'text-sm'
            }`}
          >
            {t('circle.saveCodewordBtn')}
          </button>
        </div>
        {codeError ? (
          <div className={`rounded-xl border border-[#E53935]/40 bg-[#FEE2E2] p-3 font-semibold text-[#991B1B] ${bodyCls}`}>
            {codeError}
          </div>
        ) : null}
        {codeSaved ? (
          <div className={`rounded-xl bg-[#E8F6EE] p-3 font-bold text-[#1E7A4B] ${bodyCls}`}>
            ✓ {t('circle.codewordSaved')}
          </div>
        ) : null}
      </section>
    </div>
  );
}
