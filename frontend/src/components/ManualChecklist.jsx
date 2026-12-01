import React, { useState } from 'react';
import {
  Home,
  DoorOpen,
  Droplets,
  Wheat,
  Store,
  HeartPulse,
  Footprints,
  Bandage,
  Calculator,
  Pencil,
  Check
} from 'lucide-react';
import { AUTO_COST_TABLE } from '../utils/manualCostTable';

export const MANUAL_ITEMS = [
  { id: 'roof', label: 'Roof and upper structure', hint: 'Blown-off or leaking roof, damaged ceiling', icon: Home },
  { id: 'walls', label: 'Walls, doors, and windows', hint: 'Cracked or collapsed walls, broken doors and windows', icon: DoorOpen },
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
  { id: 'uninhabitable', label: 'Home cannot be lived in', icon: Home },
  { id: 'evacuated', label: 'Household evacuated', icon: Footprints },
  { id: 'injury', label: 'Someone was injured', icon: Bandage }
];

export const MAX_NOTE_LENGTH = 300;
export const MAX_CUSTOM_AMOUNT = 10000000;

export function createManualState() {
  return { items: {}, flags: [], costMode: 'auto', customAmount: '' };
}

export function getAutoEstimate(state) {
  return Object.entries(state.items).reduce(
    (total, [id, item]) => {
      const [min, max] = AUTO_COST_TABLE[id]?.[item.level] || [0, 0];
      return { min: total.min + min, max: total.max + max };
    },
    { min: 0, max: 0 }
  );
}

export function getManualProblem(state) {
  if (Object.keys(state.items).length === 0) {
    return 'Tick at least one thing that was damaged.';
  }
  if (state.costMode === 'amount') {
    const amount = Number(state.customAmount);
    if (!state.customAmount || !Number.isFinite(amount) || amount <= 0 || amount > MAX_CUSTOM_AMOUNT) {
      return 'Enter the damage amount in pesos (up to ₱10,000,000), or switch to Auto-calculate.';
    }
  }
  return '';
}

// Matches what POST /api/assessments expects for assessmentMode "manual".
// Auto-calculate sends no amount; the server works the estimate out itself.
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
      : {})
  };
}

function formatPeso(value) {
  return `₱${Number(value).toLocaleString('en-PH')}`;
}

export default function ManualChecklist({ value, onChange }) {
  const [openNotes, setOpenNotes] = useState({});
  const selectedCount = Object.keys(value.items).length;
  const problem = getManualProblem(value);
  const estimate = getAutoEstimate(value);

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

  // Switching to manual entry starts from the auto estimate so the user only has to adjust it.
  const chooseMode = (costMode) => {
    if (costMode === value.costMode) return;
    const prefill = costMode === 'amount' && !value.customAmount && estimate.max > 0
      ? String(Math.round((estimate.min + estimate.max) / 2 / 100) * 100)
      : value.customAmount;
    onChange({ ...value, costMode, customAmount: prefill });
  };

  return (
    <div className="manual-checklist">
      <section className="manual-section" aria-labelledby="manual-damage-title">
        <h3 id="manual-damage-title" className="manual-section-title">{"What was damaged?"}</h3>
        <p className="field-help">{"Tick everything that applies, then pick how badly each was hit."}</p>
        <div className="manual-item-list">
          {MANUAL_ITEMS.map(({ id, label, hint, icon: Icon }) => {
            const selected = value.items[id];
            const noteOpen = openNotes[id] || Boolean(selected?.note);
            return (
              <div key={id} className={`manual-item${selected ? ' is-selected' : ''}`}>
                <button
                  type="button"
                  className="manual-item-toggle"
                  aria-pressed={Boolean(selected)}
                  title={hint}
                  onClick={() => toggleItem(id)}
                >
                  <span className="manual-item-check" aria-hidden>{selected && <Check size={16} />}</span>
                  <Icon size={18} aria-hidden className="manual-item-icon" />
                  <span className="manual-item-label">{label}</span>
                </button>

                {selected && (
                  <div className="manual-item-body">
                    <div role="radiogroup" aria-label={`How badly was "${label}" damaged?`} className="manual-levels">
                      {DAMAGE_LEVELS.map((level) => (
                        <button
                          key={level.value}
                          type="button"
                          role="radio"
                          aria-checked={selected.level === level.value}
                          title={level.hint}
                          className={`manual-level manual-level--${level.value}${selected.level === level.value ? ' is-active' : ''}`}
                          onClick={() => updateItem(id, { level: level.value })}
                        >{level.label}</button>
                      ))}
                    </div>
                    {noteOpen ? (
                      <>
                        <input
                          type="text"
                          className="form-input manual-note-input"
                          aria-label={`Details about "${label}"`}
                          maxLength={MAX_NOTE_LENGTH}
                          value={selected.note}
                          onChange={(event) => updateItem(id, { note: event.target.value })}
                          placeholder={"Add details"}
                        />
                        <span className="manual-counter">{selected.note.length}/{MAX_NOTE_LENGTH}</span>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="manual-link-btn"
                        onClick={() => setOpenNotes((prev) => ({ ...prev, [id]: true }))}
                      >{"+ Add details"}</button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section className="manual-section" aria-labelledby="manual-impact-title">
        <h3 id="manual-impact-title" className="manual-section-title">{"Household impact"} <span className="manual-optional">{"· optional"}</span></h3>
        <div className="manual-flag-list">
          {IMPACT_FLAGS.map(({ id, label, icon: Icon }) => (
            <label key={id} className={`manual-flag${value.flags.includes(id) ? ' is-selected' : ''}`}>
              <input
                type="checkbox"
                checked={value.flags.includes(id)}
                onChange={() => toggleFlag(id)}
              />
              <Icon size={14} aria-hidden />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </section>

      <section className="manual-section" aria-labelledby="manual-cost-title">
        <h3 id="manual-cost-title" className="manual-section-title">{"Estimated total loss"}</h3>
        <div role="radiogroup" aria-label="How do you want to set the estimated loss?" className="manual-cost-mode">
          <button
            type="button"
            role="radio"
            aria-checked={value.costMode === 'auto'}
            className={value.costMode === 'auto' ? 'is-active' : ''}
            onClick={() => chooseMode('auto')}
          ><Calculator size={14} aria-hidden /> {"Auto-calculate"}</button>
          <button
            type="button"
            role="radio"
            aria-checked={value.costMode === 'amount'}
            className={value.costMode === 'amount' ? 'is-active' : ''}
            onClick={() => chooseMode('amount')}
          ><Pencil size={14} aria-hidden /> {"Enter amount"}</button>
        </div>

        {value.costMode === 'auto' ? (
          <p className="manual-estimate" aria-live="polite">
            {selectedCount === 0
              ? 'Tick what was damaged and we will work out a typical repair cost.'
              : <>{"Typical repair cost for your selections:"} <strong>{formatPeso(estimate.min)} – {formatPeso(estimate.max)}</strong></>}
          </p>
        ) : (
          <div className="manual-amount-row">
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
                className="form-input"
                value={value.customAmount}
                onChange={(event) => onChange({ ...value, customAmount: event.target.value })}
                placeholder="25000"
              />
            </div>
            <p className="field-help">{"A best guess is fine."}</p>
          </div>
        )}
      </section>

      {problem && selectedCount > 0 && <p role="alert" className="manual-problem">{problem}</p>}
    </div>
  );
}
