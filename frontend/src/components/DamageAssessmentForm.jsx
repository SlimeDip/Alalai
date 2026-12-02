import { formatCategoryLabel, stripPlanningEstimate } from '../utils/textClean';
import { useState, useEffect, useRef } from 'react';
import {
  AlertTriangle,
  User,
  Calendar,
  ArrowRight,
  ArrowLeft,
  Sparkles,
  ClipboardList,
  Check,
  Wind,
  Droplets,
  Flame,
  Mountain,
  Activity,
  Tornado,
  Waves,
  Sun,
  CloudFog,
  ImagePlus,
  ExternalLink,
  X
} from 'lucide-react';
import {
  deleteAssessmentDraft,
  deleteAssessmentDraftImage,
  fetchAssessmentDraft,
  fetchAssessmentDraftImage,
  runDamageAssessment,
  saveAssessmentDraft,
  uploadAssessmentDraftImage
} from '../utils/assessmentApi';
import { getAssessmentEligibilityModel, getCatalogProgramPresentation } from '../utils/subsidyPresentation';
import LocationFields from './LocationFields';
import ManualChecklist, { createManualState, getManualProblem, toManualPayload } from './ManualChecklist';

const DISASTERS = [
  { value: 'Typhoon', icon: Wind, title: 'Typhoon / Strong Winds', description: 'Strong winds, roof damage' },
  { value: 'Flash Flood', icon: Droplets, title: 'Flood / Flash Flood', description: 'Water in homes or farms' },
  { value: 'Earthquake', icon: Activity, title: 'Earthquake', description: 'Cracked or collapsed walls' },
  { value: 'Landslide', icon: Mountain, title: 'Landslide / Mudflow', description: 'Mud, soil or rocks hit the home' },
  { value: 'Fire', icon: Flame, title: 'Fire Incident', description: 'Home or property burned' },
  { value: 'Volcanic Eruption', icon: CloudFog, title: 'Volcanic Ashfall', description: 'Ash on roofs and crops' },
  { value: 'Tornado', icon: Tornado, title: 'Tornado', description: 'Twister damage' },
  { value: 'Storm Surge', icon: Waves, title: 'Storm Surge', description: 'Sea water flooding the coast' },
  { value: 'Drought', icon: Sun, title: 'Drought', description: 'Dry spell hurting crops or water' },
];

const SCREENING_OUTCOME_LABELS = {
  potentialMatch: 'Potential match',
  needsMoreInformation: 'Needs more info',
  outcomeUnavailable: 'Not screened'
};

function ProgramDetailsDialog({ program, view, onClose, onChoose }) {
  const closeRef = useRef(null);
  const info = getCatalogProgramPresentation(program);
  const description = stripPlanningEstimate(info.description || info.purpose);
  const isInfoView = view === 'info';
  const sections = (isInfoView
    ? [
      ['Requirements', info.requirements],
      ['How to apply', info.applicationSteps]
    ]
    : [
      ['Why it appeared in screening', program.reasons],
      ['Information to review or provide', program.missingInformation],
      ['Conditions and limitations', program.restrictions]
    ]
  ).filter(([, items]) => items.length > 0);

  useEffect(() => {
    closeRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  return (
    <div
      className="case-dialog-backdrop"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div
        className="program-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="program-dialog-title"
      >
        <div className="program-dialog-head">
          <div className="program-dialog-heading">
            <span className={`subsidy-outcome subsidy-outcome--${program.outcomeClass}`}>
              {SCREENING_OUTCOME_LABELS[program.outcomeKey] || 'Status unavailable'}
            </span>
            <h2 id="program-dialog-title">{program.title || 'Program title unavailable'}</h2>
            {isInfoView && info.agency && <span className="field-help">{info.agency}</span>}
          </div>
          <button
            type="button"
            ref={closeRef}
            className="auth-close-btn"
            onClick={onClose}
            aria-label="Close details"
          >
            <X size={18} />
          </button>
        </div>

        <div className="program-dialog-body">
          {sections.length === 0 && !(isInfoView && description) && <p className="field-help">No details were returned for this program.</p>}
          {isInfoView && description && (
            <div className="program-dialog-section">
              <h3>About this program</h3>
              <p className="program-dialog-text">{description}</p>
            </div>
          )}
          {sections.map(([label, items]) => (
            <div key={label} className="program-dialog-section">
              <h3>{label}</h3>
              <ul>{items.map((item, index) => <li key={index}>{item}</li>)}</ul>
            </div>
          ))}
          {isInfoView && info.sourceUrl && (
            <div className="program-dialog-section">
              <a href={info.sourceUrl} target="_blank" rel="noopener noreferrer" className="program-dialog-source">
                Open program source or agency website <ExternalLink size={14} />
              </a>
              {info.lastReviewedOn && <p className="field-help">Last reviewed on {info.lastReviewedOn}</p>}
            </div>
          )}
        </div>

        <div className="program-dialog-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>{"Close"}</button>
          {program.outcomeKey !== 'noCurrentMatch' && (
            <button type="button" className="btn btn-primary" onClick={onChoose}>
              {"Choose This Program"} <ArrowRight size={15} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default function DamageAssessmentForm({ user, onSelectSubsidyForApplication, onViewReliefOptions }) {
  const [currentStep, setCurrentStep] = useState(1);
  const [detailsProgram, setDetailsProgram] = useState(null);
  const [detailsView, setDetailsView] = useState('match');
  const [inputMethod, setInputMethod] = useState(null);

  const [formData, setFormData] = useState({
    disasterType: '',
    incidentDate: new Date().toISOString().split('T')[0],
    applicantName: '',
    contactNumber: '',
    province: '',
    cityMunicipality: '',
    barangay: '',
    householdSize: 3,
    damageDescription: ''
  });

  const [manualState, setManualState] = useState(createManualState);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [damageImage, setDamageImage] = useState(null);
  const [imagePreview, setImagePreview] = useState('');
  const [draftReady, setDraftReady] = useState(false);
  const [draftStatus, setDraftStatus] = useState('loading');
  const [draftError, setDraftError] = useState('');
  const draftSaveVersion = useRef(0);
  const imageUploadVersion = useRef(0);
  const restoredImageRef = useRef(false);
  const draftSaveChainRef = useRef(Promise.resolve());
  const imageUploadChainRef = useRef(Promise.resolve());

  useEffect(() => {
    let cancelled = false;
    setDraftReady(false);
    setDraftStatus('loading');
    setDraftError('');

    const restoreDraft = async () => {
      try {
        const draft = await fetchAssessmentDraft();
        if (cancelled) return;
        if (draft) {
          setFormData(draft.formData);
          setManualState(draft.manualState || createManualState());
          setCurrentStep(draft.currentStep);
          setInputMethod(draft.inputMethod);
          if (draft.image_available) {
            const blob = await fetchAssessmentDraftImage();
            if (cancelled) return;
            if (blob) {
              const file = new File([blob], draft.image_name || 'damage-photo', {
                type: blob.type || draft.image_mime_type || 'image/jpeg'
              });
              setDamageImage(file);
              setImagePreview(URL.createObjectURL(file));
              restoredImageRef.current = true;
            }
          }
        }
        if (!cancelled) {
          setDraftReady(true);
          setDraftStatus('saved');
        }
      } catch (error) {
        if (!cancelled) {
          setDraftReady(true);
          setDraftStatus('error');
          setDraftError(error.message);
        }
      }
    };

    restoreDraft();
    return () => {
      cancelled = true;
      draftSaveVersion.current += 1;
      imageUploadVersion.current += 1;
    };
  }, [user?.id, user?.isGuest]);

  useEffect(() => {
    if (!draftReady || result || currentStep > 2) return undefined;
    const version = ++draftSaveVersion.current;
    const snapshot = { currentStep, inputMethod, formData, manualState };
    const timer = window.setTimeout(() => {
      setDraftStatus('saving');
      setDraftError('');
      const save = draftSaveChainRef.current
        .catch(() => {})
        .then(() => saveAssessmentDraft(snapshot))
        .then(() => {
          if (version === draftSaveVersion.current) setDraftStatus('saved');
        })
        .catch((error) => {
          if (version === draftSaveVersion.current) {
            const detail = error.firebaseCode ? ` (${error.firebaseCode})` : '';
            setDraftStatus('error');
            setDraftError(`${error.message}${detail}`);
          }
        });
      draftSaveChainRef.current = save;
    }, 600);
    return () => window.clearTimeout(timer);
  }, [currentStep, draftReady, formData, inputMethod, manualState, result]);

  useEffect(() => {
    if (!draftReady || !damageImage || result) return undefined;
    if (restoredImageRef.current) {
      restoredImageRef.current = false;
      return undefined;
    }

    const version = ++imageUploadVersion.current;
    setDraftStatus('saving');
    setDraftError('');
    const upload = imageUploadChainRef.current
      .catch(() => {})
      .then(() => uploadAssessmentDraftImage(damageImage))
      .then(() => {
        if (version === imageUploadVersion.current) setDraftStatus('saved');
      })
      .catch((error) => {
        if (version === imageUploadVersion.current) {
          setDraftStatus('error');
          setDraftError(error.message);
        }
      });
    imageUploadChainRef.current = upload;
    return () => {
      imageUploadVersion.current += 1;
    };
  }, [damageImage, draftReady, result]);

  useEffect(() => {
    if (user && !user.isGuest) {
      setFormData((prev) => ({
        ...prev,
        applicantName: user.name || prev.applicantName,
        contactNumber: user.mobile || prev.contactNumber,
        province: user.province || prev.province,
        cityMunicipality: user.cityMunicipality || prev.cityMunicipality,
        barangay: user.barangay || prev.barangay,
        householdSize: user.householdSize || prev.householdSize
      }));
    }
  }, [user]);

  useEffect(() => {
    return () => {
      if (imagePreview) URL.revokeObjectURL(imagePreview);
    };
  }, [imagePreview]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const selectDisaster = (value) => {
    setFormData((prev) => ({ ...prev, disasterType: value }));
    setErrorMsg('');
  };

  const handleImageChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowedTypes.includes(file.type)) {
      setErrorMsg("Please choose a JPG, PNG, or WebP image.");
      e.target.value = '';
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setErrorMsg("The image must be 8 MB or smaller.");
      e.target.value = '';
      return;
    }
    if (imagePreview) URL.revokeObjectURL(imagePreview);
    setDamageImage(file);
    setImagePreview(URL.createObjectURL(file));
    setErrorMsg('');
  };

  const clearImage = () => {
    if (imagePreview) URL.revokeObjectURL(imagePreview);
    setDamageImage(null);
    setImagePreview('');
    if (draftReady && !result) {
      const removeImage = imageUploadChainRef.current
        .catch(() => {})
        .then(() => deleteAssessmentDraftImage())
        .catch((error) => {
          setDraftStatus('error');
          setDraftError(error.message);
        });
      imageUploadChainRef.current = removeImage;
    }
  };

  const goStep = (step) => {
    setCurrentStep(step);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleStep1Next = () => {
    if (!formData.disasterType) {
      setErrorMsg("Please choose which calamity affected your home or livelihood.");
      return;
    }
    setErrorMsg('');
    setInputMethod(null);
    goStep(2);
  };

  const handleAnalyze = async (e) => {
    e.preventDefault();

    if (inputMethod === 'ai' && !formData.damageDescription.trim() && !damageImage) {
      setErrorMsg("Please provide a damage description, a photo, or both for analysis.");
      return;
    }

    if (inputMethod === 'manual') {
      const problem = getManualProblem(manualState);
      if (problem) {
        setErrorMsg(problem);
        return;
      }
    }

    setLoading(true);
    setErrorMsg('');
    try {
      await Promise.all([
        draftSaveChainRef.current.catch(() => {}),
        imageUploadChainRef.current.catch(() => {})
      ]);
      const isManual = inputMethod === 'manual';
      const assessmentPayload = isManual
        ? {
          ...toManualPayload(manualState),
          disasterType: formData.disasterType,
          householdSize: formData.householdSize
        }
        : {
          assessmentMode: 'ai',
          disasterType: formData.disasterType,
          damageDescription: formData.damageDescription,
          householdSize: formData.householdSize
        };
      const { damageDescription: _omit, ...applicantFields } = formData;
      const assessment = await runDamageAssessment({
        ...applicantFields,
        ...assessmentPayload,
        incidentDate: formData.incidentDate,
        damageImage: isManual ? null : damageImage
      });
      setResult(assessment);
      setDraftStatus('saving');
      try {
        await deleteAssessmentDraft();
        setDraftStatus('saved');
        setDraftError('');
      } catch (draftCleanupError) {
        setDraftStatus('error');
        setDraftError(`Assessment saved, but draft cleanup failed: ${draftCleanupError.message}`);
      }
      goStep(3);
    } catch (err) {
      console.error(err);
      if (err.code === 'NO_DAMAGE_DETECTED') {
        setErrorMsg("No visible damage was detected in the uploaded photo. Please describe the specific damage in the text box below so we can assess it accurately.");
      } else if (err.code === 'IRRELEVANT_IMAGE' || err.isRelevanceError) {
        setErrorMsg("The uploaded image does not appear to show disaster-related damage. Please upload a clear photo of the affected property or area.");
      } else if (err.code === 'AI_UNAVAILABLE') {
        const diagnostic = err.diagnosticCode ? ` (provider code: ${err.diagnosticCode})` : '';
        setErrorMsg(`The AI damage analysis service is temporarily unavailable. Please try again in a few moments, or use the Manual Checklist method instead.${diagnostic}`);
      } else if (err.code === 'INVALID_MANUAL_ASSESSMENT') {
        setErrorMsg(err.message);
      } else if (err.code === 'MISSING_ANALYSIS_INPUT') {
        setErrorMsg("Please provide a damage description, a damage photo, or both before running the analysis.");
      } else {
        const diagnostics = [
          err.stage && `stage: ${err.stage}`,
          err.firebaseCode && `Firebase: ${err.firebaseCode}`,
          err.diagnosticCode && `code: ${err.diagnosticCode}`
        ].filter(Boolean);
        const diagnostic = diagnostics.length ? ` (${diagnostics.join(', ')})` : '';
        setErrorMsg(`${err.message || 'The assessment could not be completed.'}${diagnostic}`);
      }
    } finally {
      setLoading(false);
    }
  };

  const getSeverityBadgeClass = (level) => {
    switch (level?.toLowerCase()) {
      case 'catastrophic':
      case 'severe':
        return 'badge-severe';
      case 'moderate':
        return 'badge-moderate';
      default:
        return 'badge-low';
    }
  };

  const startAnotherAssessment = () => {
    setCurrentStep(1);
    setInputMethod(null);
    setManualState(createManualState());
    setResult(null);
    setErrorMsg('');
    clearImage();
    setFormData((prev) => ({ ...prev, disasterType: '', damageDescription: '' }));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const eligibility = getAssessmentEligibilityModel(result);

  return (
    <div>
      {errorMsg && (
        <div className="modal-overlay" onClick={() => setErrorMsg('')}>
          <div className="modal-card notice-modal" role="alertdialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="notice-modal-icon">
              <AlertTriangle size={28} />
            </div>
            <h3>{"Assessment Notice"}</h3>
            <p>{errorMsg}</p>
            <button type="button" className="btn btn-primary" style={{ width: '100%' }} onClick={() => setErrorMsg('')}>
              {"Got It"}
            </button>
          </div>
        </div>
      )}

      {user && !user.isGuest && currentStep < 3 && (
        <p className={`assessment-draft-status assessment-draft-status--${draftStatus}`} role="status">
          {draftStatus === 'loading' && 'Loading your saved progress…'}
          {draftStatus === 'saving' && 'Saving your progress to Firebase…'}
          {draftStatus === 'saved' && 'Progress saved to your Firebase account.'}
          {draftStatus === 'error' && `Progress sync issue: ${draftError}`}
        </p>
      )}

      <div className="wizard-stepper no-print">
        <div className={`step-node ${currentStep === 1 ? 'active' : ''} ${currentStep > 1 ? 'completed' : ''}`}>
          <div className="step-number">{currentStep > 1 ? <Check size={16} /> : '1'}</div>
          <span className="step-label">{"Disaster"}</span>
        </div>
        <div className="step-connector" />
        <div className={`step-node ${currentStep === 2 ? 'active' : ''} ${currentStep > 2 ? 'completed' : ''}`}>
          <div className="step-number">{currentStep > 2 ? <Check size={16} /> : '2'}</div>
          <span className="step-label">{"Your Details"}</span>
        </div>
        <div className="step-connector" />
        <div className={`step-node ${currentStep === 3 ? 'active' : ''}`}>
          <div className="step-number">3</div>
          <span className="step-label">{"Relief Options"}</span>
        </div>
      </div>

      {currentStep === 1 && (
        <div className="modern-card">
          <h2 className="card-heading-lg">{"What disaster hit you?"}</h2>

          <div className="disaster-grid" role="group" aria-label="Type of disaster">
            {DISASTERS.map(({ value, icon: Icon, title, description }) => {
              const selected = formData.disasterType === value;
              return (
                <button
                  key={value}
                  type="button"
                  className={`disaster-card ${selected ? 'selected' : ''}`}
                  aria-pressed={selected}
                  onClick={() => selectDisaster(value)}
                >
                  <span className="disaster-card-icon" aria-hidden>
                    <Icon size={22} strokeWidth={1.9} />
                  </span>
                  <span className="disaster-card-text">
                    <strong>{title}</strong>
                    <span>{description}</span>
                  </span>
                  <span className="disaster-card-check" aria-hidden>
                    {selected && <Check size={14} strokeWidth={3} />}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="form-group" style={{ maxWidth: 280, marginTop: 20 }}>
            <label className="form-label">
              <Calendar size={15} /> {"Incident Date"}
            </label>
            <input
              type="date"
              name="incidentDate"
              value={formData.incidentDate}
              onChange={handleChange}
              className="form-input form-input-lg"
            />
          </div>

          <div style={{ marginTop: 28, display: 'flex', justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-primary btn-lg" onClick={handleStep1Next}>
              {"Next"}
              <ArrowRight size={16} />
            </button>
          </div>
        </div>
      )}

      {currentStep === 2 && loading && (
        <div className="analyzing" role="status" aria-live="polite" aria-busy="true">
          <span className="sr-only">{"Analyzing your damage report. Please wait."}</span>
          <div className="modern-card results-card">
            <div className="sk-row sk-between">
              <div className="sk-col">
                <div className="sk sk-line sk-w-20" />
                <div className="sk sk-title sk-w-60" />
              </div>
              <div className="sk sk-pill" />
            </div>
            <div className="sk-grid-2">
              <div className="sk sk-box" />
              <div className="sk sk-box" />
            </div>
            <div className="sk sk-line sk-w-100" />
            <div className="sk sk-line sk-w-80" />
            <div className="sk sk-callout" />
          </div>
          <p className="analyzing-label">{"Analyzing your damage and matching aid programs…"}</p>
          <div className="sk-cards">
            {[0, 1, 2].map((i) => (
              <div className="modern-card sk-card" key={i}>
                <div className="sk-row sk-between">
                  <div className="sk sk-chip" />
                  <div className="sk sk-line sk-w-20" />
                </div>
                <div className="sk sk-title sk-w-80" />
                <div className="sk sk-line sk-w-100" />
                <div className="sk sk-line sk-w-60" />
                <div className="sk sk-btn" />
              </div>
            ))}
          </div>
        </div>
      )}

      {currentStep === 2 && (
        <div className="modern-card" style={loading ? { display: 'none' } : undefined}>
          <h2 className="card-heading-lg">{"How Would You Like to Detail the Damages?"}</h2>
          
          {!inputMethod && (
            <div className="method-grid">
              <button type="button" className="method-card" onClick={() => setInputMethod('ai')}>
                <Sparkles size={32} aria-hidden />
                <strong>{"AI Smart Assistant"}</strong>
                <p>{"Simply describe what happened in your own words. Our smart system will calculate the damage severity and estimated cost for you."}</p>
                <span className="method-action">{"Use Smart Assistant"}</span>
              </button>
              <button type="button" className="method-card" onClick={() => setInputMethod('manual')}>
                <ClipboardList size={32} aria-hidden />
                <strong>{"Manual Damage Checklist"}</strong>
                <p>{"Prefer not to type? Tick what was damaged, say how badly, and give your estimated loss. Scored by fixed rules, with no AI involved."}</p>
                <span className="method-action">{"Use Checklist"}</span>
              </button>
            </div>
          )}

          {inputMethod && (
            <form onSubmit={handleAnalyze}>
              {inputMethod === 'ai' && (
                <>
                  <div className="form-group">
                    <textarea
                      name="damageDescription"
                      aria-label="Describe the damage to your home or belongings"
                      value={formData.damageDescription}
                      onChange={handleChange}
                      rows={5}
                      className="form-textarea form-input-lg"
                      placeholder={"Example: The typhoon blew off our roof. The bedroom flooded and our mattress and rice were ruined."}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{"Add a damage photo · optional"}</label>
                    <p className="field-help">{"JPG, PNG or WebP, up to 8 MB. The photo must match the selected disaster."}</p>
                    {!damageImage ? (
                      <label className="upload-drop">
                        <ImagePlus size={24} aria-hidden />
                        <span><strong>{"Choose a photo"}</strong> {"from your device"}</span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={handleImageChange}
                          className="upload-drop-input"
                        />
                      </label>
                    ) : (
                      <div className="image-upload-preview">
                        <img src={imagePreview} alt={"Selected damage photo preview"} />
                        <button type="button" className="btn btn-secondary btn-sm" onClick={clearImage}>
                          <X size={14} /> {"Remove photo"}
                        </button>
                      </div>
                    )}
                  </div>
                </>
              )}

              {inputMethod === 'manual' && (
                <ManualChecklist value={manualState} onChange={setManualState} />
              )}

              <details className="optional-details">
                <summary>{"Applicant name and address"} · {"optional"}</summary>
                <div className="form-grid" style={{ marginTop: 12 }}>
                  <div className="form-group">
                    <label className="form-label"><User size={15} /> {"Applicant Full Name"}</label>
                    <input type="text" name="applicantName" value={formData.applicantName} onChange={handleChange} className="form-input" />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{"Contact Number"}</label>
                    <input type="text" name="contactNumber" value={formData.contactNumber} onChange={handleChange} className="form-input" />
                  </div>
                </div>
                <div style={{ marginTop: 8 }}>
                  <LocationFields
                    values={{
                      province: formData.province,
                      cityMunicipality: formData.cityMunicipality,
                      barangay: formData.barangay,
                    }}
                    onChangeField={(field, value) =>
                      setFormData((prev) => ({ ...prev, [field]: value }))
                    }
                    includeStreet={false}
                    required={false}
                  />
                </div>
              </details>

              <div className="form-actions-row">
                <button type="button" className="btn btn-secondary btn-lg" onClick={() => setInputMethod(null)}>
                  <ArrowLeft size={16} /> {"Change method"}
                </button>
                <button type="submit" disabled={loading} className="btn btn-primary btn-lg">
                  {loading ? '…' : "Assess Damage & Find Aid"}
                  {!loading && <Sparkles size={18} />}
                </button>
              </div>
            </form>
          )}

          {!inputMethod && (
            <div style={{ marginTop: 24 }}>
              <button type="button" className="btn btn-secondary" onClick={() => goStep(1)}>
                <ArrowLeft size={16} /> {"Back"}
              </button>
            </div>
          )}
        </div>
      )}

      {currentStep === 3 && result && (
        <div>
          <div className="modern-card results-card report">
            <header className="report-head">
              <div>
                <p className="report-kicker">{"Damage assessment"}</p>
                <h2 title={`Ref: ${result.id}`}>{"Assessment Summary"}</h2>
              </div>
              <span className={`badge ${getSeverityBadgeClass(result.severity_level)}`}>
                {"Severity Level"}: {result.severity_level}
              </span>
            </header>

            <dl className="report-figures">
              <div className="report-figure report-figure--main">
                <dt>{"Estimated repair cost"}</dt>
                <dd>
                  ₱{result.estimated_cost_min?.toLocaleString()}
                  <span> – </span>
                  ₱{result.estimated_cost_max?.toLocaleString()}
                </dd>
              </div>
              <div className="report-figure">
                <dt>{"Damage categories"}</dt>
                <dd className="report-tags">
                  {result.damage_categories?.length
                    ? result.damage_categories.map((cat, idx) => <span key={idx}>{formatCategoryLabel(cat)}</span>)
                    : <em>{"None identified"}</em>}
                </dd>
              </div>
            </dl>

            <section className="report-section">
              <h3>{"Summary"}</h3>
              <p>{result.damage_summary}</p>
            </section>

            {result.safety_precautions?.length > 0 && (
              <section className="report-section">
                <details className="report-safety">
                  <summary>
                    <h3>{"Safety precautions"}</h3>
                    <span>{result.safety_precautions.length}</span>
                  </summary>
                  <ul>
                    {result.safety_precautions.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </details>
              </section>
            )}

            <footer className="report-foot">
              <button type="button" className="btn btn-secondary" onClick={() => goStep(2)}>
                <ArrowLeft size={14} /> {"Back"}
              </button>
              <div className="report-foot-right">
                <button type="button" className="btn btn-secondary" onClick={onViewReliefOptions}>
                  {"Browse all aid options"}
                </button>
                <button type="button" className="btn btn-primary" onClick={startAnotherAssessment}>
                  {"New assessment"}
                </button>
              </div>
            </footer>
          </div>

          <div style={{ marginTop: 28 }}>
            <h3 className="card-heading-lg" style={{ marginBottom: 8 }}>{"Aid programs you may qualify for"}</h3>
            {eligibility.state === 'empty' ? (
              <p className="field-help">{"No program screening results are available for this assessment."}</p>
            ) : (
              <div className="subsidy-grid">
                {eligibility.programs.map((sub, index) => (
                  <article
                    key={sub.id || `${sub.title || 'program'}-${index}`}
                    className={`subsidy-card subsidy-screening-card subsidy-screening-card--${sub.outcomeClass}`}
                  >
                    <div className="program-card-body">
                      <div className="program-card-top">
                        <span className={`subsidy-outcome subsidy-outcome--${sub.outcomeClass}`}>
                          {SCREENING_OUTCOME_LABELS[sub.outcomeKey] || 'Status unavailable'}
                        </span>
                        <span className="program-card-amount">
                          {Number(sub.amount_display) > 0
                            ? `₱${Number(sub.amount_display).toLocaleString()}`
                            : "Amount varies"}
                        </span>
                      </div>
                      <h4 className="program-card-title">
                        {sub.title || "Program title unavailable"}
                      </h4>
                      {sub.short_description && (
                        <p className="program-card-desc">{stripPlanningEstimate(sub.short_description)}</p>
                      )}
                      <button
                        type="button"
                        className="program-card-more-btn"
                        aria-haspopup="dialog"
                        onClick={() => { setDetailsView('match'); setDetailsProgram(sub); }}
                      >
                        {"See why it matched and what to prepare"}
                      </button>
                    </div>
                    <div className={`program-card-actions${sub.outcomeKey === 'noCurrentMatch' ? ' program-card-actions--info-only' : ''}`}>
                      <button
                        type="button"
                        className="btn btn-secondary program-card-info-btn"
                        aria-haspopup="dialog"
                        onClick={() => { setDetailsView('info'); setDetailsProgram(sub); }}
                      >
                        {"More info"}
                      </button>
                      {sub.outcomeKey !== 'noCurrentMatch' && (
                        <button
                          type="button"
                          className="btn btn-primary program-card-cta"
                          onClick={() =>
                            onSelectSubsidyForApplication({
                              subsidy: sub,
                              assessment: result,
                              applicant: formData,
                              returnTab: 'assessment'
                            })
                          }
                        >
                          {"Choose This Program"}
                          <ArrowRight size={15} />
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      {detailsProgram && (
        <ProgramDetailsDialog
          program={detailsProgram}
          view={detailsView}
          onClose={() => setDetailsProgram(null)}
          onChoose={() => {
            const program = detailsProgram;
            setDetailsProgram(null);
            onSelectSubsidyForApplication({
              subsidy: program,
              assessment: result,
              applicant: formData,
              returnTab: 'assessment'
            });
          }}
        />
      )}
    </div>
  );
}