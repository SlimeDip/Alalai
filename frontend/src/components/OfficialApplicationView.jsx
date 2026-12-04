import { useState, useEffect, useMemo, useRef } from 'react';
import {
  Save,
  CheckCircle2,
  FileText,
  Edit3,
  Eye,
  Download,
  Printer,
  ArrowLeft,
} from 'lucide-react';
import {
  saveBrowserApplication,
  saveAccountApplication,
  removeBrowserApplication,
  fetchAccountApplications,
  readSavedApplications,
  getApplicationProgram
} from '../utils/applicationStorage';
import { buildPdfFilename, createApplicationPdf, shareOrDownloadPdf } from '../utils/applicationPdf';
import { fetchOwnedRecoveryCases } from '../utils/assessmentApi';
import { fetchSubsidyCatalog } from '../utils/subsidyApi';
import { getAssessmentEligibilityModel } from '../utils/subsidyPresentation';
import {
  applyApplicationAutofill,
  applyCaseAutofill,
  calculateAge,
  createApplicationFormData,
  getApplicationCompleteness,
  getApplicationAutofillValues,
  getCaseAutofillValues,
  sortApplicationsByRecency
} from '../utils/applicationForm';
import LocationFields from './LocationFields';
import MoneyInput from './MoneyInput';

const PROGRAM_REQUIRED_MESSAGE = 'Choose the aid program this application is for.';
const ATTESTATION_REQUIRED_MESSAGE = 'Confirm the sworn attestation before saving or printing this application.';

export default function OfficialApplicationView({
  initialData,
  user,
  onSavedSuccess,
  onBack,
}) {
  const [activeView, setActiveView] = useState('editor'); // 'editor' | 'preview'
  const [previewScale, setPreviewScale] = useState(1);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [formData, setFormData] = useState(() => createApplicationFormData(initialData, user));

  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState('');
  const [saveError, setSaveError] = useState('');
  const [recoveryCases, setRecoveryCases] = useState([]);
  const [casesError, setCasesError] = useState('');
  const [catalog, setCatalog] = useState([]);
  const [catalogError, setCatalogError] = useState('');
  const feedbackRef = useRef(null);
  const previewWrapperRef = useRef(null);
  // Fields the user typed into themselves; case auto-fill never overwrites these.
  const editedFieldsRef = useRef(new Set());
  const isAccountUser = Boolean(user && !user.isGuest);
  // Earlier saved applications that can supply personal details for this one (same case only).
  const [savedApplications, setSavedApplications] = useState([]);

  useEffect(() => {
    let active = true;
    const load = isAccountUser ? fetchAccountApplications() : Promise.resolve(readSavedApplications());
    load
      .then((applications) => { if (active) setSavedApplications(sortApplicationsByRecency(applications)); })
      .catch(() => { if (active) setSavedApplications([]); });
    return () => { active = false; };
  }, [isAccountUser, user]);

  // Only an application under the same recovery case can supply details; newest first.
  const autofillSource = useMemo(() => {
    if (!formData.case_id) return null;
    return savedApplications.find((application) => (
      application.id !== formData.id
      && application.case_id === formData.case_id
      && Object.keys(getApplicationAutofillValues(application)).length > 0
    )) || null;
  }, [savedApplications, formData.id, formData.case_id]);

  // A new application is filled in automatically from the latest one saved under the same case.
  // Only personal details are copied (never damage or amount), and anything already filled in
  // or typed by the person is kept.
  const autoFilledCaseRef = useRef('');
  useEffect(() => {
    if (formData.id || initialData?.fullRecord) return;
    const caseId = formData.case_id;
    if (!caseId || !autofillSource || autoFilledCaseRef.current === caseId) return;
    autoFilledCaseRef.current = caseId;
    const values = Object.fromEntries(
      Object.entries(getApplicationAutofillValues(autofillSource))
        .filter(([field]) => !editedFieldsRef.current.has(field))
    );
    setFormData((current) => (
      current.case_id === caseId
        ? applyApplicationAutofill(current, values, { onlyUnfilled: true }).next
        : current
    ));
  }, [autofillSource, formData.case_id, formData.id, initialData]);

  useEffect(() => {
    if (activeView !== 'preview') {
      setPreviewScale(1);
      return;
    }

    const updatePreviewScale = () => {
      const wrapper = previewWrapperRef.current;
      if (!wrapper || window.innerWidth > 640) {
        setPreviewScale(1);
        return;
      }

      const scale = Math.min(1, wrapper.clientWidth / 640);
      setPreviewScale((currentScale) =>
        Math.abs(currentScale - scale) < 0.001 ? currentScale : scale
      );
    };

    updatePreviewScale();
    window.addEventListener('resize', updatePreviewScale);
    const resizeObserver = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(updatePreviewScale)
      : null;
    if (resizeObserver && previewWrapperRef.current) {
      resizeObserver.observe(previewWrapperRef.current);
    }

    return () => {
      window.removeEventListener('resize', updatePreviewScale);
      resizeObserver?.disconnect();
    };
  }, [activeView]);

  // Bring the result of Save / Print into view; the message sits at the top of the page, while
  // the buttons that trigger it are at the bottom, so it would otherwise go unnoticed.
  useEffect(() => {
    if (!saveError && !saveSuccess) return;
    const target = saveError === PROGRAM_REQUIRED_MESSAGE
      ? document.getElementById('application-program')
      : feedbackRef.current;
    if (!target) return;
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (target.id === 'application-program') target.focus({ preventScroll: true });
  }, [saveError, saveSuccess]);

  useEffect(() => {
    let active = true;
    fetchSubsidyCatalog()
      .then((subsidies) => { if (active) setCatalog(subsidies); })
      .catch((error) => { if (active) setCatalogError(error.message); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    if (!isAccountUser) {
      setRecoveryCases([]);
      setCasesError('');
      return () => { active = false; };
    }

    setCasesError('');
    fetchOwnedRecoveryCases()
      .then((cases) => {
        if (active) setRecoveryCases(cases);
      })
      .catch((error) => {
        if (active) setCasesError(error.message);
      })

    return () => { active = false; };
  }, [isAccountUser, user]);

  useEffect(() => {
    if (!formData.case_id) return;
    const recoveryCase = recoveryCases.find(
      (candidate) => candidate.case_id === formData.case_id
    );
    if (!recoveryCase) return;

    setFormData((current) => {
      if (current.case_id !== formData.case_id) return current;
      const { next, changed } = applyCaseAutofill(
        current,
        getCaseAutofillValues(recoveryCase),
        editedFieldsRef.current
      );
      return changed.length > 0 ? next : current;
    });
  }, [formData.case_id, recoveryCases]);

  const selectedProgram = getApplicationProgram(formData);
  const completeness = useMemo(
    () => getApplicationCompleteness(formData, selectedProgram),
    [formData, selectedProgram]
  );
  const isMissing = (field) => completeness.fields.has(field);
  const Req = ({ field }) => (isMissing(field) ? <span className="req-star" aria-hidden>*</span> : null);
  const invalid = (field, base) => `${base}${isMissing(field) ? ' is-invalid' : ''}`;

  const handleProgramChange = (event) => {
    const title = event.target.value;
    const previousProgram = catalog.find((subsidy) => subsidy.title === selectedProgram);
    const nextProgram = catalog.find((subsidy) => subsidy.title === title);
    setSaveError('');
    setFormData((prev) => {
      const previousAmount = Number(prev.requested_amount_php) || 0;
      const amountUntouched = previousAmount === 0
        || previousAmount === Number(previousProgram?.max_amount_php);
      return {
        ...prev,
        applied_subsidies: title ? [title] : [],
        ...(nextProgram && amountUntouched
          ? { requested_amount_php: nextProgram.max_amount_php || 0 }
          : {})
      };
    });
  };

  const hasAgriculturalProgram = formData.applied_subsidies.some((program) =>
    /sure|crop insurance|pcic|agricultural|farm|fish/i.test(program)
  );

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    editedFieldsRef.current.add(name);
    setFormData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
      ...(name === 'birth_date' ? { applicant_age: calculateAge(value) } : {}),
      ...(name === 'civil_status' && value.includes('Single')
        ? { spouse_name: 'N/A', children_count: 'N/A' }
        : {})
    }));
  };

  // Downloading, sharing or printing the application is what completes the "submitted" step.
  const markSubmitted = async () => {
    try {
      await persistApplication('SUBMITTED');
      return true;
    } catch (error) {
      console.error('Could not record the submission', error);
      return false;
    }
  };

  const checkReadyToExport = () => {
    if (!selectedProgram) {
      setSaveError(PROGRAM_REQUIRED_MESSAGE);
      setActiveView('editor');
      return false;
    }
    if (!formData.sworn_attestation) {
      setSaveError(ATTESTATION_REQUIRED_MESSAGE);
      setActiveView('editor');
      return false;
    }
    return true;
  };

  const handlePrint = () => {
    if (!checkReadyToExport()) return;
    setSaveError('');
    setActiveView('preview');
    // Let the preview render before the print dialog captures the page.
    setTimeout(async () => {
      window.print();
      await markSubmitted();
    }, 200);
  };

  const handleSavePdf = async () => {
    if (!checkReadyToExport()) return;
    setSaveError('');
    setSaveSuccess('');
    setPdfBusy(true);
    try {
      const form = previewWrapperRef.current?.querySelector('.official-form-container');
      const blob = await createApplicationPdf(form);
      const filename = buildPdfFilename(formData, selectedProgram);
      const result = await shareOrDownloadPdf(blob, filename, `${selectedProgram} application`);
      if (result === 'cancelled') return;
      const recorded = await markSubmitted();
      // No banner on success; only warn if the record could not be saved.
      if (!recorded) setSaveSuccess('The PDF was created, but it could not be saved to your records. Use Save Application.');
    } catch (error) {
      console.error('PDF export failed', error);
      setSaveError('We could not create the PDF. Use Print and choose "Save as PDF" instead.');
    } finally {
      setPdfBusy(false);
    }
  };

  // Saves the application to the account (or this browser). `status` is only passed when the
  // person has just downloaded, shared or printed it, which marks it as submitted.
  const persistApplication = async (status = '') => {
    const application = {
      ...formData,
      status: status || formData.status || '',
      applicant_name: formData.applicant_name || user?.name || 'Guest'
    };
    let savedApplication;
    if (user && !user.isGuest) {
      savedApplication = await saveAccountApplication(application);
      // A browser-only record becomes an account record, so drop the browser copy.
      if (typeof application.id === 'string' && application.id.startsWith('LOCAL-')) {
        removeBrowserApplication(application.id);
      }
    } else {
      savedApplication = saveBrowserApplication(application);
    }
    setFormData((prev) => ({
      ...prev,
      id: savedApplication.id,
      reference_number: savedApplication.reference_number,
      case_id: savedApplication.case_id,
      status: savedApplication.status
    }));
    if (onSavedSuccess) onSavedSuccess(savedApplication);
    return savedApplication;
  };

  const handleSaveToDatabase = async () => {
    if (!selectedProgram) {
      setSaveError(PROGRAM_REQUIRED_MESSAGE);
      return;
    }
    if (!formData.sworn_attestation) {
      setSaveError(ATTESTATION_REQUIRED_MESSAGE);
      return;
    }
    setSaving(true);
    setSaveSuccess('');
    setSaveError('');
    try {
      const savedApplication = await persistApplication();
      setSaveSuccess(`${user && !user.isGuest ? 'Record saved to your account.' : 'Record saved in this browser.'} ${savedApplication.reference_number}`);
    } catch (err) {
      setSaveError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const linkedCase = recoveryCases.find((recoveryCase) => recoveryCase.case_id === formData.case_id);
  const screenedProgramTitles = linkedCase
    ? getAssessmentEligibilityModel({
      eligibility_results: linkedCase.eligibility_results,
      matched_subsidies: linkedCase.recommended_subsidies
    }).programs
      .map((program) => program.title)
      .filter((title) => typeof title === 'string' && title.trim())
    : [];

  return (
    <div>
      <div className="flow-card no-print" style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h2 className="flow-heading">
              <FileText size={20} color="var(--primary)" />
              {"Disaster Assistance Application"}
            </h2>
            <p className="flow-subheading">
              {"Application for"}:{' '}
              {selectedProgram
                ? <strong>{selectedProgram}</strong>
                : <strong className="program-missing-text">No program chosen yet</strong>}
            </p>
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onBack}>
              <ArrowLeft size={14} /> {"Back"}
            </button>
            <div className="segmented application-view-toggle">
              <button
                type="button"
                className={`btn btn-sm ${activeView === 'editor' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setActiveView('editor')}
              >
                <Edit3 size={14} /> {"Edit Details"}
              </button>
              <button
                type="button"
                className={`btn btn-sm ${activeView === 'preview' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setActiveView('preview')}
              >
                <Eye size={14} /> {"A4 Print Preview"}
              </button>
            </div>

            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handlePrint}
              title={"Print (A4)"}
            >
              <Printer size={14} /> {"Print"}
            </button>
            <button
              type="button"
              className="btn-pill-dark"
              style={{ fontSize: 13, padding: '8px 18px' }}
              onClick={handleSavePdf}
              disabled={pdfBusy}
              aria-busy={pdfBusy}
              title={"Download or share this application as a PDF"}
            >
              <Download size={14} />
              {pdfBusy ? "Creating PDF…" : "Save / Share PDF"}
            </button>
          </div>
        </div>

        {saveSuccess && (
          <div role="status" className="alert alert-success" ref={feedbackRef}>
            <CheckCircle2 size={16} />
            <strong>{saveSuccess}</strong>
          </div>
        )}
        {saveError && (
          <div role="alert" className="alert alert-error" ref={feedbackRef} tabIndex={-1}>
            {saveError}
          </div>
        )}
      </div>

      {activeView === 'editor' && (
        <div className="application-editor no-print">
          <section className="app-section">
            <h3 className="app-section-title"><span>1</span>{"Aid program"}</h3>
            <div className="form-group">
              <label className="form-label" htmlFor="application-program">
                {"This application is for"}<Req field="program" />
              </label>
              <select
                id="application-program"
                name="program"
                value={selectedProgram}
                onChange={handleProgramChange}
                className={`form-select${saveError === PROGRAM_REQUIRED_MESSAGE || isMissing('program') ? ' is-invalid' : ''}`}
                aria-required="true"
                aria-invalid={saveError === PROGRAM_REQUIRED_MESSAGE}
              >
                <option value="">{"Select an aid program"}</option>
                {selectedProgram && !catalog.some((subsidy) => subsidy.title === selectedProgram) && (
                  <option value={selectedProgram}>{selectedProgram}</option>
                )}
                {screenedProgramTitles.length > 0 && (
                  <optgroup label="Recommended for this case">
                    {screenedProgramTitles.map((title) => (
                      <option key={`screened-${title}`} value={title}>{title}</option>
                    ))}
                  </optgroup>
                )}
                <optgroup label={screenedProgramTitles.length ? 'Other aid programs' : 'Aid programs'}>
                  {catalog
                    .filter((subsidy) => !screenedProgramTitles.includes(subsidy.title))
                    .map((subsidy) => (
                      <option key={subsidy.id || subsidy.title} value={subsidy.title}>{subsidy.title}</option>
                    ))}
                </optgroup>
              </select>
              {catalogError && <p role="alert" className="field-help">{catalogError}</p>}
              {casesError && <p role="alert" className="field-help">{casesError}</p>}
            </div>
          </section>

          <section className="app-section">
            <h3 className="app-section-title"><span>2</span>{"Applicant"}</h3>
            <div className="app-grid">
<div className="form-group">
              <label className="form-label">{"Applicant Full Name"}<Req field="applicant_name" /></label>
              <input
                type="text"
                name="applicant_name"
                value={formData.applicant_name}
                onChange={handleChange}
                className={invalid('applicant_name', 'form-input')}
                placeholder="Hal. Juan Dela Cruz"
              />
            </div>
<div className="form-group">
              <label className="form-label">{"Age"}<Req field="applicant_age" /></label>
              <input
                type="number"
                name="applicant_age"
                value={formData.applicant_age}
                onChange={handleChange}
                className={invalid('applicant_age', 'form-input')}
              />
            </div>
<div className="form-group">
              <label className="form-label">Date of birth<Req field="birth_date" /></label>
              <input type="date" name="birth_date" value={formData.birth_date} onChange={handleChange} className={invalid('birth_date', 'form-input')} />
            </div>
<div className="form-group">
              <label className="form-label">Sex<Req field="sex" /></label>
              <select name="sex" value={formData.sex} onChange={handleChange} className={invalid('sex', 'form-select')}>
                <option value="">Select</option>
                <option value="Female">Female</option>
                <option value="Male">Male</option>
                <option value="Intersex">Intersex</option>
                <option value="Prefer not to say">Prefer not to say</option>
              </select>
            </div>
<div className="form-group">
              <label className="form-label">{"Civil Status"}<Req field="civil_status" /></label>
              <select
                name="civil_status"
                value={formData.civil_status}
                onChange={handleChange}
                className={invalid('civil_status', 'form-select')}
              >
                <option value="">Select</option>
                <option value="Kasal (Married)">Kasal (Married)</option>
                <option value="Walang Asawa (Single)">Walang Asawa (Single)</option>
                <option value="Biyudo/Biyuda (Widowed)">Biyudo / Biyuda</option>
                <option value="Solo Parent">Solo Parent</option>
              </select>
            </div>
<div className="form-group">
              <label className="form-label">{"Contact Number"}<Req field="contact_number" /></label>
              <input
                type="text"
                name="contact_number"
                value={formData.contact_number}
                onChange={handleChange}
                className={invalid('contact_number', 'form-input')}
                placeholder="0917-000-0000"
              />
            </div>
            </div>
          </section>

          <section className="app-section">
            <h3 className="app-section-title"><span>3</span>{"Identification"}</h3>
            <div className="app-grid">
<div className="form-group">
              <label className="form-label">{"Valid ID Type"}<Req field="valid_id_type" /></label>
              <select
                name="valid_id_type"
                value={formData.valid_id_type}
                onChange={handleChange}
                className={invalid('valid_id_type', 'form-select')}
              >
                <option value="">Select ID type</option>
                <option value="Philippine National ID (PhilSys)">PhilSys National ID</option>
                <option value="Senior Citizen ID">Senior Citizen ID</option>
                <option value="Barangay Certificate of Indigency">Barangay Certificate / ID</option>
                <option value="Voters ID / Certification">Voter's ID / Certification</option>
                <option value="PWD ID Card">PWD ID Card</option>
                <option value="SSS / UMID / GSIS Card">SSS / UMID / GSIS Card</option>
              </select>
            </div>
<div className="form-group">
              <label className="form-label">{"ID Number"}<Req field="valid_id_number" /></label>
              <input
                type="text"
                name="valid_id_number"
                value={formData.valid_id_number}
                onChange={handleChange}
                className={invalid('valid_id_number', 'form-input')}
                placeholder="Hal. 1234-5678-9012"
              />
            </div>
            </div>
          </section>

          <section className="app-section">
            <h3 className="app-section-title"><span>4</span>{"Home address"}</h3>
            <LocationFields
              values={{
                province: formData.province,
                cityMunicipality: formData.city_municipality,
                barangay: formData.barangay,
                purokStreet: formData.purok_street,
              }}
              onChangeField={(field, value) => {
                const keyMap = {
                  province: 'province',
                  cityMunicipality: 'city_municipality',
                  barangay: 'barangay',
                  purokStreet: 'purok_street',
                };
                editedFieldsRef.current.add(keyMap[field]);
                setFormData((prev) => ({ ...prev, [keyMap[field]]: value }));
              }}
              includeStreet={true}
              required={true}
              invalidFields={['province', 'city_municipality', 'barangay'].filter(isMissing).map((f) => ({ province: 'province', city_municipality: 'cityMunicipality', barangay: 'barangay' }[f]))}
            />
          </section>

          <section className="app-section">
            <h3 className="app-section-title"><span>5</span>{"Household"}</h3>
            <div className="app-grid">
<div className="form-group">
              <label className="form-label">Household members<Req field="household_members_count" /></label>
              <input type="number" min="1" name="household_members_count" value={formData.household_members_count} onChange={handleChange} className={invalid('household_members_count', 'form-input')} />
            </div>
<div className="form-group">
                <label className="form-label">{"Spouse name"}</label>
                <input
                  type="text"
                  name="spouse_name"
                  value={formData.spouse_name}
                  onChange={handleChange}
                  className="form-input"
                  placeholder={(formData.civil_status || '').includes('Single') ? 'N/A' : "Spouse name"}
                />
              </div>
<div className="form-group">
                <label className="form-label">{"Number of children"}</label>
                <input
                  type="text"
                  name="children_count"
                  value={formData.children_count}
                  onChange={handleChange}
                  className="form-input"
                  placeholder={(formData.civil_status || '').includes('Single') ? 'N/A' : '0'}
                />
              </div>
<div className="form-group">
              <label className="form-label">Occupation / livelihood</label>
              <input type="text" name="occupation" value={formData.occupation} onChange={handleChange} className="form-input" placeholder="Farmer, fisherfolk, vendor, employee" />
            </div>
<div className="form-group">
              <label className="form-label">Beneficiary category</label>
              <select name="beneficiary_category" value={formData.beneficiary_category} onChange={handleChange} className="form-select">
                <option value="">Select if applicable</option>
                <option value="Disaster-affected household">Disaster-affected household</option>
                <option value="Farmer">Farmer</option>
                <option value="Fisherfolk">Fisherfolk</option>
                <option value="Livelihood worker / microenterprise">Livelihood worker / microenterprise</option>
              </select>
            </div>
            </div>
          </section>

          <section className="app-section">
            <h3 className="app-section-title"><span>6</span>{"Disaster and damage"}</h3>
            <div className="app-grid">
<div className="form-group">
              <label className="form-label">{"Disaster Event"}<Req field="disaster_type" /></label>
              <input
                type="text"
                name="disaster_type"
                value={formData.disaster_type}
                onChange={handleChange}
                className={invalid('disaster_type', 'form-input')}
              />
            </div>
<div className="form-group">
              <label className="form-label">{"Incident Date"}<Req field="incident_date" /></label>
              <input
                type="date"
                name="incident_date"
                value={formData.incident_date}
                onChange={handleChange}
                className={invalid('incident_date', 'form-input')}
              />
            </div>
<div className="form-group">
              <label className="form-label">{"Estimated Damage (₱)"}<Req field="estimated_damage_php" /></label>
              <MoneyInput
                name="estimated_damage_php"
                value={formData.estimated_damage_php}
                onChange={handleChange}
                className={invalid('estimated_damage_php', 'form-input')}
              />
            </div>
<div className="form-group">
              <label className="form-label">{"Requested Amount of Aid (₱)"}<Req field="requested_amount_php" /></label>
              <MoneyInput
                name="requested_amount_php"
                value={formData.requested_amount_php}
                onChange={handleChange}
                className={invalid('requested_amount_php', 'form-input')}
              />
            </div>
            </div>
            <div className="app-stack">
<div className="form-group">
            <label className="form-label">{"Damage Summary"}<Req field="damage_summary" /></label>
            <textarea
              name="damage_summary"
              rows={3}
              value={formData.damage_summary}
              onChange={handleChange}
              className={invalid('damage_summary', 'form-textarea')}
            />
          </div>
<div className="form-group">
            <label className="form-label">{"Family Needs"}</label>
            <input
              type="text"
              name="declared_needs"
              value={formData.declared_needs}
              onChange={handleChange}
              className="form-input"
            />
          </div>
            </div>
          </section>

          {hasAgriculturalProgram && (
            <section className="app-section">
              <h3 className="app-section-title"><span>7</span>{"Farm / fishery details (optional)"}</h3>
              <p className="field-help">{"Only for farmers or fisherfolk applying to an agricultural or crop-insurance program."}</p>
              <div className="app-grid">
                <div className="form-group">
                  <label className="form-label">RSBSA registration number</label>
                  <input type="text" name="rsbsa_number" value={formData.rsbsa_number} onChange={handleChange} className="form-input" />
                </div>
                <div className="form-group">
                  <label className="form-label">Farm / fishery activity</label>
                  <input type="text" name="agricultural_activity" value={formData.agricultural_activity} onChange={handleChange} className="form-input" placeholder="Rice, vegetables, livestock, fishing" />
                </div>
                <div className="form-group">
                  <label className="form-label">Farm / fishery location</label>
                  <input type="text" name="farm_fishery_location" value={formData.farm_fishery_location} onChange={handleChange} className="form-input" />
                </div>
                <div className="form-group">
                  <label className="form-label">Land / fishing tenure</label>
                  <select name="land_tenure" value={formData.land_tenure} onChange={handleChange} className="form-select">
                    <option value="">Select if applicable</option>
                    <option value="Owner">Owner</option>
                    <option value="Tenant / leaseholder">Tenant / leaseholder</option>
                    <option value="Co-owner">Co-owner</option>
                    <option value="Communal / no formal title">Communal / no formal title</option>
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">PCIC policy number</label>
                  <input type="text" name="pcic_policy_number" value={formData.pcic_policy_number} onChange={handleChange} className="form-input" placeholder="If crop insurance claim" />
                </div>
              </div>
            </section>
          )}

          <details className="app-section app-optional">
            <summary>{"Optional: representative and barangay reference"}</summary>
            <div className="app-grid">
<div className="form-group">
              <label className="form-label">Barangay certificate / incident reference</label>
              <input type="text" name="barangay_certificate_reference" value={formData.barangay_certificate_reference} onChange={handleChange} className="form-input" placeholder="Reference number, if issued" />
            </div>
<div className="form-group">
              <label className="form-label">Authorized representative</label>
              <input type="text" name="representative_name" value={formData.representative_name} onChange={handleChange} className="form-input" placeholder="Only if filing for someone else" />
            </div>
<div className="form-group">
              <label className="form-label">Representative relationship</label>
              <input type="text" name="representative_relationship" value={formData.representative_relationship} onChange={handleChange} className="form-input" />
            </div>
<div className="form-group">
              <label className="form-label">Representative contact</label>
              <input type="text" name="representative_contact" value={formData.representative_contact} onChange={handleChange} className="form-input" />
            </div>
            </div>
          </details>

          <section className="app-section app-final">
            <div className="app-confirm">
            <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
              <input
                type="checkbox"
                name="sworn_attestation"
                checked={formData.sworn_attestation}
                onChange={handleChange}
                style={{ marginTop: 4 }}
              />
              <span>
                <strong>{"I confirm the information in this application is true and accurate to the best of my knowledge."}</strong>
                <span className="field-help" style={{ display: 'block' }}>
                  {"You must check this box before saving or printing. This confirms your statement to Alalai; it does not submit the form to an agency."}
                </span>
              </span>
            </label>
          </div>
            <div className="app-actions">
              <button type="button" className="btn btn-primary btn-lg" disabled={saving} onClick={handleSaveToDatabase}>
                <Save size={16} /> {saving ? '…' : "Save Application"}
              </button>
            </div>
          </section>
        </div>
      )}

      {/* VIEW 2: OFFICIAL PRINTABLE INTAKE SHEET (STRICT A4 SIZING) — always mounted so print works from editor mode */}
      <div
        className={
          activeView === 'preview'
            ? 'intake-sheet-print-host intake-sheet-print-host--visible-on-screen'
            : 'intake-sheet-print-host'
        }
      >
          <div
            ref={previewWrapperRef}
            className={`official-form-wrapper${activeView === 'preview' ? ' official-form-wrapper--preview' : ''}`}
          >
            <div
              className="official-form-container"
              style={{ zoom: previewScale }}
            >
              <div className="official-header">
                <div className="official-republic">DISASTER RELIEF INTAKE SLIP</div>
                <div className="official-dept" style={{ fontSize: '9pt', fontWeight: 600 }}>
                  Independent community assistance document
                </div>
                <div style={{ fontSize: '7.5pt', fontWeight: 600, marginTop: 4 }}>
                  Not affiliated with any government agency
                </div>
                <div className="official-form-title">
                  {selectedProgram
                    ? selectedProgram.toUpperCase()
                    : 'AID PROGRAM APPLICATION'}
                </div>

                <div className="official-meta-bar">
                  <span>{"REFERENCE NO."}: <strong>{formData.reference_number || "TO BE SAVED"}</strong></span>
                  <span>{"DATE"}: <strong>{new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}</strong></span>
                </div>
              </div>

              <div className="official-section-title">
                I. IMPORMASYON NG APLIKANTE AT TIRAHAN (APPLICANT INFORMATION)
              </div>
              <table className="official-table">
                <tbody>
                  <tr>
                    <th style={{ width: '25%' }}>Pangalan ng Ulo ng Pamilya</th>
                    <td style={{ width: '45%' }}><strong>{formData.applicant_name || '________________________'}</strong></td>
                    <th style={{ width: '15%' }}>{"Age"}</th>
                    <td style={{ width: '15%' }}>{formData.applicant_age || '___'} taong gulang</td>
                  </tr>
                  <tr>
                    <th>{"Civil Status"}</th>
                    <td>{formData.civil_status || '____________'}</td>
                    <th>Birth date / sex</th>
                    <td>{formData.birth_date || 'N/A'}{formData.sex ? ` • ${formData.sex}` : ''}</td>
                  </tr>
                  <tr>
                    <th>Uri ng Valid ID</th>
                    <td>{formData.valid_id_type || '____________'}</td>
                    <th>Telepono</th>
                    <td>{formData.contact_number || 'N/A'}</td>
                  </tr>
                  <tr>
                    <th>ID Number</th>
                    <td colSpan={3}><strong>{formData.valid_id_number || '____________________'}</strong></td>
                  </tr>
                  <tr>
                    <th>Tirahan (Address)</th>
                    <td colSpan={3}>
                      {[formData.purok_street, formData.barangay, formData.city_municipality, formData.province]
                        .filter(Boolean)
                        .join(', ') || 'Barangay, Munisipyo, Lalawigan'}
                    </td>
                  </tr>
                  <tr>
                    <th>Household size</th>
                    <td>{formData.household_members_count || '___'} member(s)</td>
                    <th>Occupation</th>
                    <td>{formData.occupation || '____________'}</td>
                  </tr>
                  {formData.beneficiary_category
                    && String(formData.beneficiary_category).trim().toLowerCase() !== String(formData.occupation || '').trim().toLowerCase() && (
                    <tr>
                      <th>Beneficiary category</th>
                      <td colSpan={3}>{formData.beneficiary_category}</td>
                    </tr>
                  )}
                  <tr>
                    <th>Barangay reference</th>
                    <td colSpan={3}>{formData.barangay_certificate_reference || 'Not yet issued'}</td>
                  </tr>
                </tbody>
              </table>

              <div className="official-section-title">
                II. PAGTATAYA NG PINSALA AT KALAMIDAD (DISASTER & DAMAGE PROFILE)
              </div>
              <table className="official-table">
                <tbody>
                  <tr>
                    <th style={{ width: '25%' }}>Uri ng Kalamidad</th>
                    <td style={{ width: '40%' }}><strong>{formData.disaster_type}</strong></td>
                    <th style={{ width: '15%' }}>{"Incident Date"}</th>
                    <td style={{ width: '20%' }}>{formData.incident_date}</td>
                  </tr>
                  <tr>
                    <th>Antas ng Pinsala</th>
                    <td>
                      <strong style={{ textTransform: 'uppercase' }}>{formData.damage_level} DAMAGE</strong>
                    </td>
                    <th>Tantiya ng Halaga</th>
                    <td><strong>₱{Number(formData.estimated_damage_php || 0).toLocaleString()}</strong></td>
                  </tr>
                  <tr>
                    <th>{"Damage Summary"}</th>
                    <td colSpan={3} style={{ fontStyle: 'italic', padding: '6px' }}>
                      "{formData.damage_summary || 'Naisagawa ang pagsusuri batay sa testimonya ng mamamayan.'}"
                    </td>
                  </tr>
                  <tr>
                    <th>Programa / Hinihiling na Ayuda</th>
                    <td colSpan={3}>
                      <strong>
                        {selectedProgram || '________________________ (program not chosen)'}
                      </strong>
                      <span style={{ marginLeft: 12 }}>
                        (Halaga: ₱{Number(formData.requested_amount_php || 0).toLocaleString()})
                      </span>
                    </td>
                  </tr>
                  <tr>
                    <th>{"Family Needs"}</th>
                    <td colSpan={3}>{formData.declared_needs}</td>
                  </tr>
                  {hasAgriculturalProgram && (
                    <>
                      <tr>
                        <th>RSBSA Number</th>
                        <td>{formData.rsbsa_number || 'N/A'}</td>
                        <th>Activity</th>
                        <td>{formData.agricultural_activity || 'N/A'}</td>
                      </tr>
                      <tr>
                        <th>Farm / Fishery Location</th>
                        <td>{formData.farm_fishery_location || 'N/A'}</td>
                        <th>PCIC Policy</th>
                        <td>{formData.pcic_policy_number || 'N/A'}</td>
                      </tr>
                    </>
                  )}
                </tbody>
              </table>

              <div className="official-section-title">
                III. ASAWA AT MGA ANAK (SPOUSE AND CHILDREN)
              </div>
              <table className="official-table">
                <thead>
                  <tr>
                    <th style={{ width: '55%' }}>{"Spouse name"}</th>
                    <th style={{ width: '20%' }}>{"Number of children"}</th>
                    <th style={{ width: '25%' }}>Household relationship</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td><strong>{formData.spouse_name || 'N/A'}</strong></td>
                    <td>{formData.children_count || 'N/A'}</td>
                    <td>{"Spouse and children"}</td>
                  </tr>
                </tbody>
              </table>

              <div className="official-section-title">
                IV. MGA KALAKIP NA DOKUMENTO (ATTACHMENT CHECKLIST)
              </div>
              <div className="official-checklist-grid">
                <div>{"Valid government-issued ID or acceptable local ID"}</div>
                <div>{"Proof of residence or Barangay certification"}</div>
                <div>{"Damage photos or inspection documentation"}</div>
                <div>{"Property, crop, or business loss supporting records"}</div>
              </div>
              <p className="official-footer-note">
                {"Bring valid copies of the required documents and confirm the latest checklist with the receiving office. Alalai does not verify or store attachments through this printout."}
              </p>

              <div className="official-attestation-box">
                <strong>SINUMPAANG SALAYSAY (SWORN ATTESTATION):</strong><br />
                {formData.sworn_attestation
                  ? 'Ako ay taos-pusong nagpapatunay sa ilalim ng parusa ng batas na ang lahat ng impormasyong nakatala sa dokumentong ito ay totoo at tumpak ayon sa aking pinakamahusay na kaalaman. Ang tulong na aking hihilingin ay gagamitin lamang para sa agarang pagbangon ng aming pamilya mula sa sakunang naganap.'
                  : "Attestation not confirmed. This application is not ready to be submitted."}
              </div>

              <div className="official-signature-block">
                <div className="sig-box">
                  <div className="sig-line"></div>
                  <div className="sig-label">{formData.applicant_name || 'LAGDA NG APLIKANTE'}</div>
                  <div className="sig-sub">Lagda sa Ibabaw ng Limbag na Pangalan</div>
                </div>

                <div className="sig-box">
                  <div className="sig-line"></div>
                  <div className="sig-label">PUNONG BARANGAY / BDRRMC OFFICER</div>
                  <div className="sig-sub">Pangalan, Lagda, at Opisyal na Tatak ng Barangay</div>
                </div>
              </div>

              <div className="official-footer-note">
                Alal<span>ai</span> Calamity Portal • {"Prepared by the user. Saving or printing this document does not submit it to any agency or confirm approval."}
              </div>
            </div>

          </div>
      </div>
    </div>
  );
}