import React from 'react';
import {
  Home,
  DoorOpen,
  Droplets,
  Wheat,
  Store,
  HeartPulse,
  Users,
  Footprints,
  Bandage,
  Check
} from 'lucide-react';

export const MANUAL_ITEMS = [
  { id: 'roof', label: 'Roof and upper structure', hint: 'Blown-off or leaking roof, damaged ceiling', icon: Home },
  { id: 'walls', label: 'Walls, doors, and windows', hint: 'Cracked, collapsed or broken walls, doors, windows', icon: DoorOpen },
  { id: 'flood', label: 'Flood or water damage', hint: 'Water inside the house, ruined floors or furniture', icon: Droplets },
  { id: 'agri', label: 'Crops or agricultural equipment', hint: 'Damaged crops, livestock shelters, farm or fishing gear', icon: Wheat },
  { id: 'store', label: 'Store, business, or livelihood tools', hint: 'Lost stock, damaged shop or work tools', icon: Store },
  { id: 'medical', label: 'Medical or essential household items', hint: 'Medicines, medical devices, appliances, documents', icon: HeartPulse }
];

export const DAMAGE_LEVELS = [
  { value: 'minor', label: 'Minor', hint: 'Still usable, needs repair' },
  { value: 'major', label: 'Major', hint: 'Not usable until repaired' },
  { value: 'destroyed', label: 'Destroyed', hint: 'Total loss' }
];

export const IMPACT_FLAGS = [
  { id: 'uninhabitable', label: 'Home cannot be lived in right now', icon: Home },
  { id: 'evacuated', label: 'Household had to evacuate', icon: Footprints },
  { id: 'injury', label: 'Someone in the household was injured', icon: Bandage }
];

export const COST_TIERS = [
  { value: 'under15', label: 'Under ₱15,000' },
  { value: '15to40', label: '₱15,000 to ₱40,000' },
  { value: '40to100', label: '₱40,000 to ₱100,000' },
  { value: 'over100', label: 'Over ₱100,000' }
];

export const MAX_NOTE_LENGTH = 300;
export const MAX_CUSTOM_AMOUNT = 10000000;

export function createManualState() {
  return { items: {}, flags: [], costMode: 'tier', costTier: '15to40', customAmount: '' };
}

export function getManualProblem(state) {
  if (Object.keys(state.items).length === 0) {
    return 'Tick at least one thing that was damaged.';
  }
  if (state.costMode === 'amount') {
    const amount = Number(state.customAmount);
    if (!state.customAmount || !Number.isFinite(amount) || amount <= 0 || amount > MAX_CUSTOM_AMOUNT) {
      return 'Enter the damage amount in pesos (up to ₱10,000,000), or pick a range instead.';
    }
  }
  return '';
}

// Matches what POST /api/assessments expects for assessmentMode "manual".
export function toManualPayload(state) {
  return {
    assessmentMode: 'manual',
    manualItems: MANUAL_ITEMS
      .filter((item) => state.items[item.id])
      .map((item) => ({
        id: item.id,
        level: state.items[item.id].level,
        note: (state.items[item.id].note || '').trim()
      })),
    manualFlags: state.flags,
    ...(state.costMode === 'amount'
      ? { customAmount: Math.round(Number(state.customAmount)) }
      : { costTier: state.costTier })
  };
}

function formatPeso(value) {
  return `₱${Number(value).toLocaleString('en-PH')}`;
}

export default function ManualChecklist({ value, onChange }) {
  const selectedCount = Object.keys(value.items).length;
  const problem = getManualProblem(value);

  const toggleItem = (id) => {
    const items = { ...value.items };
    if (items[id]) delete items[id];
    else items[id] = { level: 'major', note: '' };
    onChange({ ...value, items });
  };

  const updateItem = (id, patch) => {
    onChange({ ...value, items: { ...value.items, [id]: { ...value.items[id], ...patch } } });
  };

  const toggleFlag = (id) => {
    const flags = value.flags.includes(id)
      ? value.flags.filter((flag) => flag !== id)
      : [...value.flags, id];
    onChange({ ...value, flags });
  };

  const costSummary = value.costMode === 'amount'
    ? (value.customAmount ? formatPeso(value.customAmount) : '—')
    : COST_TIERS.find((tier) => tier.value === value.costTier)?.label;

  return (
    <div className="manual-checklist">
      <ol className="manual-steps" aria-label="Checklist progress">
        <li className={selectedCount > 0 ? 'is-done' : 'is-current'}><span>1</span>{"What was damaged"}</li>
        <li className={selectedCount > 0 ? 'is-current' : ''}><span>2</span>{"How your household is affected"}</li>
        <li className={problem ? '' : 'is-done'}><span>3</span>{"Estimated loss"}</li>
      </ol>

      <section className="manual-section" aria-labelledby="manual-damage-title">
        <h3 id="manual-damage-title" className="manual-section-title">{"1. What was damaged?"}</h3>
        <p className="field-help">{"Tick everything that applies, then tell us how badly each one was hit."}</p>
        <div className="manual-item-list">
          {MANUAL_ITEMS.map(({ id, label, hint, icon: Icon }) => {
            const selected = value.items[id];
            return (
              <div key={id} className={`manual-item${selected ? ' is-selected' : ''}`}>
                <button
                  type="button"
                  className="manual-item-toggle"
                  aria-pressed={Boolean(selected)}
                  onClick={() => toggleItem(id)}
                >
                  <span className="manual-item-icon" aria-hidden><Icon size={20} /></span>
                  <span className="manual-item-text">
                    <strong>{label}</strong>
                    <small>{hint}</small>
                  </span>
                  <span className="manual-item-check" aria-hidden>{selected && <Check size={16} />}</span>
                </button>

                {selected && (
                  <div className="manual-item-detail">
                    <div role="radiogroup" aria-label={`How badly was "${label}" damaged?`} className="manual-levels">
                      {DAMAGE_LEVELS.map((level) => (
                        <button
                          key={level.value}
                          type="button"
                          role="radio"
                          aria-checked={selected.level === level.value}
                          className={`manual-level manual-level--${level.value}${selected.level === level.value ? ' is-active' : ''}`}
                          onClick={() => updateItem(id, { level: level.value })}
                        >
                          <strong>{level.label}</strong>
                          <small>{level.hint}</small>
                        </button>
                      ))}
                    </div>
                    <label className="form-label" htmlFor={`manual-note-${id}`}>{"Details (optional)"}</label>
                    <textarea
                      id={`manual-note-${id}`}
                      className="form-textarea"
                      rows={2}
                      maxLength={MAX_NOTE_LENGTH}
                      value={selected.note}
                      onChange={(event) => updateItem(id, { note: event.target.value })}
                      placeholder={"Example: Half of the roof was blown off, bedroom ceiling collapsed."}
                    />
                    <span className="field-help manual-counter">{selected.note.length}/{MAX_NOTE_LENGTH}</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section className="manual-section" aria-labelledby="manual-impact-title">
        <h3 id="manual-impact-title" className="manual-section-title">{"2. How is your household affected?"}</h3>
        <p className="field-help">{"Optional. This helps rate how urgent your situation is."}</p>
        <div className="manual-flag-list">
          {IMPACT_FLAGS.map(({ id, label, icon: Icon }) => (
            <label key={id} className={`manual-flag${value.flags.includes(id) ? ' is-selected' : ''}`}>
              <input
                type="checkbox"
                checked={value.flags.includes(id)}
                onChange={() => toggleFlag(id)}
              />
              <Icon size={18} aria-hidden />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </section>

      <section className="manual-section" aria-labelledby="manual-cost-title">
        <h3 id="manual-cost-title" className="manual-section-title">{"3. Estimated total loss (₱)"}</h3>
        <div role="radiogroup" aria-label="How do you want to enter the loss?" className="manual-cost-mode">
          <button
            type="button"
            role="radio"
            aria-checked={value.costMode === 'tier'}
            className={value.costMode === 'tier' ? 'is-active' : ''}
            onClick={() => onChange({ ...value, costMode: 'tier' })}
          >{"Pick a range"}</button>
          <button
            type="button"
            role="radio"
            aria-checked={value.costMode === 'amount'}
            className={value.costMode === 'amount' ? 'is-active' : ''}
            onClick={() => onChange({ ...value, costMode: 'amount' })}
          >{"I know the amount"}</button>
        </div>

        {value.costMode === 'tier' ? (
          <div role="radiogroup" aria-label="Estimated damage range" className="manual-tier-grid">
            {COST_TIERS.map((tier) => (
              <button
                key={tier.value}
                type="button"
                role="radio"
                aria-checked={value.costTier === tier.value}
                className={`manual-tier${value.costTier === tier.value ? ' is-active' : ''}`}
                onClick={() => onChange({ ...value, costTier: tier.value })}
              >{tier.label}</button>
            ))}
          </div>
        ) : (
          <div className="form-group">
            <label className="form-label" htmlFor="manual-custom-amount">{"Amount in pesos"}</label>
            <div className="manual-amount">
              <span aria-hidden>₱</span>
              <input
                id="manual-custom-amount"
                type="number"
                inputMode="numeric"
                min="1"
                max={MAX_CUSTOM_AMOUNT}
                step="1"
                className="form-input form-input-lg"
                value={value.customAmount}
                onChange={(event) => onChange({ ...value, customAmount: event.target.value })}
                placeholder="25000"
              />
            </div>
            <p className="field-help">{"A best guess is fine. We use a range of about 20% either side of it."}</p>
          </div>
        )}
      </section>

      <aside className="manual-summary" aria-live="polite">
        <div className="manual-summary-head">
          <Users size={16} aria-hidden /> <strong>{"Your checklist so far"}</strong>
        </div>
        {selectedCount === 0 ? (
          <p className="field-help">{"Nothing ticked yet."}</p>
        ) : (
          <ul>
            {MANUAL_ITEMS.filter((item) => value.items[item.id]).map((item) => (
              <li key={item.id}>
                {item.label} — <strong>{DAMAGE_LEVELS.find((level) => level.value === value.items[item.id].level)?.label}</strong>
              </li>
            ))}
            {value.flags.length > 0 && (
              <li>{IMPACT_FLAGS.filter((flag) => value.flags.includes(flag.id)).map((flag) => flag.label).join('; ')}</li>
            )}
            <li>{"Estimated loss"}: <strong>{costSummary}</strong></li>
          </ul>
        )}
        {problem && selectedCount > 0 && <p role="alert" className="field-help manual-problem">{problem}</p>}
      </aside>
    </div>
  );
}
