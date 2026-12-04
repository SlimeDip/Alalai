import { useState, useEffect, useLayoutEffect, useRef } from 'react';
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  linkWithCredential,
  linkWithPopup,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInAnonymously,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile
} from 'firebase/auth';
import Header from './components/Header';
import Footer from './components/Footer';
import LandingPage from './components/LandingPage';
import RecoveryDashboard from './components/RecoveryDashboard';
import AuthModal from './components/AuthModal';
import VerifyEmailGate from './components/VerifyEmailGate';
import DamageAssessmentForm from './components/DamageAssessmentForm';
import SubsidyCatalog from './components/SubsidyCatalog';
import OfficialApplicationView from './components/OfficialApplicationView';
import SavedApplicationsList from './components/SavedApplicationsList';
import AidLedger from './components/AidLedger';
import { migrateBrowserApplications } from './utils/applicationStorage';
import RecoveryCaseWorkspace from './components/RecoveryCaseWorkspace';
import {
  createCaseApplicationContext,
  createCaseProgramApplicationContext
} from './utils/recoveryCaseWorkspace';
import { auth, firebaseConfigured } from './firebase';
import { apiFetch } from './utils/apiFetch';
import { friendlyMessage } from './utils/friendlyError';

export default function App() {
  const [activeTab, setActiveTab] = useState('landing');
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [user, setUser] = useState({ isGuest: true, name: 'Guest' });
  const [firebaseAuthReady, setFirebaseAuthReady] = useState(!auth);
  const [authModalMode, setAuthModalMode] = useState('signin');
  // Set while a signed-in (non-guest) Firebase account has not verified its email yet.
  const [unverifiedEmail, setUnverifiedEmail] = useState(null);
  const profileLoadRequest = useRef(0);
  const verificationSentFor = useRef('');
  const anonymousTransferToken = useRef('');
  const anonymousSignIn = useRef(null);

  useEffect(() => {
    const updateOnlineState = () => setIsOnline(navigator.onLine);
    window.addEventListener('online', updateOnlineState);
    window.addEventListener('offline', updateOnlineState);
    return () => {
      window.removeEventListener('online', updateOnlineState);
      window.removeEventListener('offline', updateOnlineState);
    };
  }, []);

  const [selectedApplicationData, setSelectedApplicationData] = useState(null);
  const [applicationFormVersion, setApplicationFormVersion] = useState(0);
  const [workflowCaseId, setWorkflowCaseId] = useState('');

  // The dashboard stays mounted once opened, so coming back to it shows what you left
  // (same case, same scroll spot) instead of fetching everything again.
  const [dashboardMounted, setDashboardMounted] = useState(false);
  const [dashboardRefresh, setDashboardRefresh] = useState(0);
  const dashboardScroll = useRef(0);
  if (activeTab === 'dashboard' && !dashboardMounted) setDashboardMounted(true);

  useEffect(() => {
    if (activeTab !== 'dashboard') return undefined;
    const remember = () => { dashboardScroll.current = window.scrollY; };
    window.addEventListener('scroll', remember, { passive: true });
    return () => window.removeEventListener('scroll', remember);
  }, [activeTab]);

  useLayoutEffect(() => {
    if (activeTab === 'dashboard') window.scrollTo({ top: dashboardScroll.current });
    else if (activeTab === 'assessment') window.scrollTo({ left: 0, top: 0 });
  }, [activeTab]);

  useEffect(() => {
    try {
      localStorage.removeItem('alalai_user');
    } catch {}
    if (!auth) return undefined;
    return onAuthStateChanged(auth, async (firebaseUser) => {
      const requestId = ++profileLoadRequest.current;
      if (!firebaseUser) {
        setFirebaseAuthReady(false);
        setUnverifiedEmail(null);
        setUser({ isGuest: true, name: 'Guest' });
        if (!anonymousSignIn.current) {
          anonymousSignIn.current = signInAnonymously(auth)
            .catch((error) => {
              console.error('Unable to start an anonymous Firebase session:', error);
            })
            .finally(() => {
              anonymousSignIn.current = null;
              setFirebaseAuthReady(true);
            });
        }
        return;
      }
      setFirebaseAuthReady(true);
      if (firebaseUser.isAnonymous) {
        setUnverifiedEmail(null);
        setUser({ id: firebaseUser.uid, isGuest: true, name: 'Guest', email: '' });
        return;
      }
      setUnverifiedEmail(firebaseUser.emailVerified ? null : (firebaseUser.email || ''));
      try {
        const response = await apiFetch('/api/auth/me');
        const result = await response.json().catch(() => ({}));
        if (requestId !== profileLoadRequest.current) return;
        if (!response.ok || !result.success) {
          if (response.status === 403 || response.status === 409) {
            await signOut(auth);
            return;
          }
          throw new Error(result.error || 'Unable to load your account.');
        }
        if (requestId === profileLoadRequest.current) setUser(result.data);
      } catch (error) {
        console.error('Unable to load the signed-in profile:', error);
        if (requestId === profileLoadRequest.current) {
          setUser({
            id: firebaseUser.uid,
            name: firebaseUser.displayName || firebaseUser.email || 'Account',
            email: firebaseUser.email || '',
            isGuest: false
          });
        }
      }
    });
  }, []);

  // Move guest/browser-only applications into the account as soon as someone is signed in.
  useEffect(() => {
    if (user && !user.isGuest) {
      migrateBrowserApplications().catch(() => {});
    }
  }, [user]);

  const transferAnonymousCases = async (idToken) => {
    if (!idToken) return;
    const response = await apiFetch('/api/assessments/transfer-anonymous', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ anonymousIdToken: idToken })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success) {
      throw new Error(result.error || 'Unable to transfer cases from the guest session.');
    }
    anonymousTransferToken.current = '';
  };

  const handleAuth = async (mode, credentials) => {
    if (!firebaseConfigured) {
      throw new Error('Firebase is not configured. Add the VITE_FIREBASE_* settings and restart the app.');
    }

    const email = credentials.email.trim();
    const existingSignup = mode === 'signup'
      && auth.currentUser?.email?.toLowerCase() === email.toLowerCase();
    try {
      if (!auth.currentUser && anonymousSignIn.current) await anonymousSignIn.current;
      if (mode === 'signin' && auth.currentUser?.isAnonymous) {
        anonymousTransferToken.current = await auth.currentUser.getIdToken();
      }
      if (mode === 'signup') {
        let firebaseUser = auth.currentUser;
        if (!existingSignup) {
          const result = firebaseUser?.isAnonymous
            ? await linkWithCredential(
              firebaseUser,
              EmailAuthProvider.credential(email, credentials.password)
            )
            : await createUserWithEmailAndPassword(auth, email, credentials.password);
          firebaseUser = result.user;
          const displayName = [credentials.firstName, credentials.middleName, credentials.lastName]
            .filter(Boolean).join(' ');
          await updateProfile(firebaseUser, { displayName });
        }
        if (!firebaseUser.emailVerified && verificationSentFor.current !== firebaseUser.uid) {
          await sendEmailVerification(firebaseUser);
          verificationSentFor.current = firebaseUser.uid;
        }
      } else {
        await signInWithEmailAndPassword(auth, email, credentials.password);
        if (anonymousTransferToken.current && auth.currentUser?.emailVerified) {
          await transferAnonymousCases(anonymousTransferToken.current);
        }
      }
    } catch (error) {
      const messages = {
        'auth/credential-already-in-use': 'An account already exists for this email. Sign in instead.',
        'auth/email-already-in-use': 'An account already exists for this email. Sign in instead.',
        'auth/invalid-credential': 'Email or password is incorrect.',
        'auth/invalid-email': 'Enter a valid email address.',
        'auth/operation-not-allowed': 'Email/password sign-in is disabled in Firebase Authentication settings.',
        'auth/network-request-failed': 'Could not reach Firebase. Check your internet connection and try again.',
        'auth/too-many-requests': 'Too many attempts. Please wait a while and try again.',
        'auth/user-disabled': 'This Firebase account has been disabled.',
        'auth/weak-password': 'Firebase rejected that password. Choose a stronger password.'
      };
      throw new Error(messages[error.code] || error.message || 'Unable to authenticate with Firebase.');
    }
    profileLoadRequest.current += 1;
    // linkWithCredential does not fire onAuthStateChanged, so set the gate explicitly.
    if (auth.currentUser && !auth.currentUser.isAnonymous && !auth.currentUser.emailVerified) {
      setUnverifiedEmail(auth.currentUser.email || email);
    }

    if (mode === 'signup') {
      const response = await apiFetch('/api/auth/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firstName: credentials.firstName,
          middleName: credentials.middleName,
          lastName: credentials.lastName,
          mobile: credentials.mobile,
          province: credentials.province,
          cityMunicipality: credentials.cityMunicipality,
          barangay: credentials.barangay,
          purokStreet: credentials.purokStreet,
          householdSize: credentials.householdSize,
          civilStatus: credentials.civilStatus,
          sex: credentials.sex,
          birthDate: credentials.birthDate,
          occupation: credentials.occupation,
          beneficiaryCategory: credentials.beneficiaryCategory,
          validIdType: credentials.validIdType,
          idNumber: credentials.idNumber,
          spouseName: credentials.spouseName,
          childrenCount: credentials.childrenCount
        })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) {
        if (response.status === 403 || response.status === 409) await signOut(auth);
        throw new Error(result.error || 'Your Firebase account was created, but the profile could not be saved.');
      }
      setUser(result.data);
    } else {
      const response = await apiFetch('/api/auth/me');
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) {
        if (response.status === 403 || response.status === 409) await signOut(auth);
        throw new Error(result.error || 'Unable to load your account.');
      }
      setUser(result.data);
    }
  };

  const handlePasswordReset = async (email) => {
    if (!firebaseConfigured) {
      throw new Error('Firebase is not configured. Add the VITE_FIREBASE_* settings and restart the app.');
    }

    try {
      await sendPasswordResetEmail(auth, email);
    } catch (error) {
      if (error.code === 'auth/user-not-found' || error.code === 'auth/user-disabled') return;

      const messages = {
        'auth/invalid-email': 'Enter a valid email address.',
        'auth/operation-not-allowed': 'Password reset is disabled in Firebase Authentication settings.',
        'auth/network-request-failed': 'Could not reach Firebase. Check your internet connection and try again.',
        'auth/too-many-requests': 'Too many attempts. Please wait a while and try again.'
      };
      throw new Error(messages[error.code] || error.message || 'Unable to send a password reset email.');
    }
  };

  const handleGoogleAuth = async () => {
    if (!firebaseConfigured) {
      throw new Error('Firebase is not configured. Add the VITE_FIREBASE_* settings and restart the app.');
    }

    const provider = new GoogleAuthProvider();
    try {
      if (!auth.currentUser && anonymousSignIn.current) {
        throw new Error('Please wait for your guest session to finish starting, then try Google again.');
      }
      const currentUser = auth.currentUser;
      if (currentUser?.isAnonymous) {
        anonymousTransferToken.current = await currentUser.getIdToken();
      }
      if (currentUser?.isAnonymous) {
        try {
          await linkWithPopup(currentUser, provider);
          anonymousTransferToken.current = '';
        } catch (error) {
          if (error.code !== 'auth/credential-already-in-use') throw error;
          await signInWithPopup(auth, provider);
          await transferAnonymousCases(anonymousTransferToken.current);
        }
      } else {
        await signInWithPopup(auth, provider);
      }

      if (anonymousTransferToken.current) {
        await transferAnonymousCases(anonymousTransferToken.current);
      }

      const response = await apiFetch('/api/auth/me');
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) {
        if (response.status === 403 || response.status === 409) await signOut(auth);
        throw new Error(result.error || 'Unable to load your Google account.');
      }
      profileLoadRequest.current += 1;
      setUser(result.data);
    } catch (error) {
      const messages = {
        'auth/account-exists-with-different-credential': 'An account already exists for this email. Sign in with its original method.',
        'auth/unauthorized-domain': 'This app domain is not authorized in Firebase Authentication settings.',
        'auth/operation-not-allowed': 'Google sign-in is disabled in Firebase Authentication settings.',
        'auth/popup-blocked': 'Your browser blocked the Google sign-in window. Allow pop-ups and try again.',
        'auth/popup-closed-by-user': 'Google sign-in was cancelled.',
        'auth/cancelled-popup-request': 'Another Google sign-in window is already open.',
        'auth/network-request-failed': 'Could not reach Firebase. Check your internet connection and try again.'
      };
      throw new Error(messages[error.code] || error.message || 'Unable to sign in with Google.');
    }
  };

  const handleProfileUpdate = async (profile) => {
    const response = await apiFetch('/api/auth/me', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(profile)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success) throw new Error(friendlyMessage(result.error, 'Unable to update profile.'));
    setUser(result.data);
  };

  const handleResendVerification = async () => {
    const currentUser = auth?.currentUser;
    if (!currentUser) throw new Error('Please sign in again.');
    try {
      await sendEmailVerification(currentUser);
    } catch (error) {
      throw new Error(error.code === 'auth/too-many-requests'
        ? 'Too many requests. Please wait a few minutes before resending.'
        : error.message || 'Unable to send the verification email.');
    }
  };

  // Re-reads the account from Firebase; unlocks the app only once Firebase reports it verified.
  const handleCheckVerification = async () => {
    const currentUser = auth?.currentUser;
    if (!currentUser || currentUser.isAnonymous) return false;
    await currentUser.reload();
    if (!auth.currentUser?.emailVerified) return false;
    await auth.currentUser.getIdToken(true); // refresh the email_verified claim for the API
    setUnverifiedEmail(null);
    profileLoadRequest.current += 1;
    if (anonymousTransferToken.current) {
      try { await transferAnonymousCases(anonymousTransferToken.current); } catch (error) { console.error(error); }
    }
    try {
      const response = await apiFetch('/api/auth/me');
      const result = await response.json().catch(() => ({}));
      if (response.ok && result.success) setUser(result.data);
    } catch (error) {
      console.error('Unable to load the verified profile:', error);
    }
    return true;
  };

  const handleDeleteAccount = async () => {
    const response = await apiFetch('/api/auth/me', { method: 'DELETE' });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success) {
      throw new Error(friendlyMessage(result.error, 'Unable to delete your account.'));
    }
    profileLoadRequest.current += 1;
    anonymousTransferToken.current = '';
    try { await signOut(auth); } catch { /* the Firebase user is already gone */ }
    setUnverifiedEmail(null);
    setUser({ isGuest: true, name: 'Guest' });
    setActiveTab('landing');
  };

  const handleLogout = async () => {
    await signOut(auth);
    setUser({ isGuest: true, name: 'Guest' });
  };

  const handleContinueAsGuest = async () => {
    if (auth?.currentUser && !auth.currentUser.isAnonymous) await signOut(auth);
    const guestUser = { isGuest: true, name: 'Guest' };
    setUser(guestUser);
    setAuthModalOpen(false);
  };

  const handleSelectSubsidyForApplication = ({ subsidy, assessment, applicant, returnTab = 'subsidies' }) => {
    setSelectedApplicationData({
      subsidy,
      assessment,
      applicant,
      caseId: assessment?.case_id ?? null,
      caseLabel: assessment
        ? [
          assessment.disaster_type,
          [assessment.barangay, assessment.city_municipality, assessment.province]
            .filter(Boolean)
            .join(', '),
          assessment.incident_date
        ].filter(Boolean).join(' — ')
        : '',
      returnTab
    });
    setApplicationFormVersion((version) => version + 1);
    setActiveTab('application');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectSavedApplication = (savedItem) => {
    setSelectedApplicationData({
      fullRecord: savedItem,
      returnTab: 'saved'
    });
    setApplicationFormVersion((version) => version + 1);
    setActiveTab('application');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectCaseRelatedApplication = (savedItem) => {
    setSelectedApplicationData({
      fullRecord: savedItem,
      returnTab: 'cases'
    });
    setApplicationFormVersion((version) => version + 1);
    setActiveTab('application');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePrepareApplicationFromCase = (recoveryCase, relatedApplications) => {
    setSelectedApplicationData(
      createCaseApplicationContext(recoveryCase, relatedApplications)
    );
    setApplicationFormVersion((version) => version + 1);
    setActiveTab('application');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleApplyToProgramFromCase = (recoveryCase, program, relatedApplications) => {
    setSelectedApplicationData(
      createCaseProgramApplicationContext(recoveryCase, program, relatedApplications)
    );
    setApplicationFormVersion((version) => version + 1);
    setActiveTab('application');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDashboardPrepareApplication = (recoveryCase, relatedApplications) => {
    setSelectedApplicationData({
      ...createCaseApplicationContext(recoveryCase, relatedApplications),
      returnTab: 'dashboard'
    });
    setApplicationFormVersion((version) => version + 1);
    setActiveTab('application');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDashboardOpenApplication = (savedItem) => {
    setSelectedApplicationData({
      fullRecord: savedItem,
      returnTab: 'dashboard'
    });
    setApplicationFormVersion((version) => version + 1);
    setActiveTab('application');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNavigateToCaseWorkflow = (tab, caseId) => {
    setWorkflowCaseId(caseId || '');
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const dashboardProps = {
    user,
    onStartCase: () => setActiveTab('assessment'),
    onOpenLogin: () => { setAuthModalMode('signin'); setAuthModalOpen(true); },
    onOpenCases: (caseId) => handleNavigateToCaseWorkflow('cases', caseId),
    onPrepareApplication: handleDashboardPrepareApplication,
    onApplyToProgram: (recoveryCase, program) => {
      setSelectedApplicationData({
        ...createCaseProgramApplicationContext(recoveryCase, program),
        returnTab: 'dashboard'
      });
      setApplicationFormVersion((version) => version + 1);
      setActiveTab('application');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    onOpenApplication: handleDashboardOpenApplication,
    onOpenAidOptions: () => setActiveTab('subsidies'),
    onOpenSaved: () => setActiveTab('saved'),
    onOpenAidLedger: (caseId) => handleNavigateToCaseWorkflow('aid', caseId)
  };

  return (
    <div className="app-outer-frame">
      {unverifiedEmail !== null && (
        <VerifyEmailGate
          email={unverifiedEmail}
          onResend={handleResendVerification}
          onCheck={handleCheckVerification}
          onSignOut={handleLogout}
        />
      )}
      <div className="app-main-canvas" inert={unverifiedEmail !== null} aria-hidden={unverifiedEmail !== null ? 'true' : undefined}>
        {!isOnline && (
          <div className="offline-notice" role="status">
            Offline: cached aid programs and applications saved in this browser are available. Account sync and live services need internet.
          </div>
        )}
        <Header
          activeTab={activeTab}
          onNavigate={(tab) => {
            setWorkflowCaseId('');
            setActiveTab(tab);
          }}
          user={user}
          onOpenLogin={() => { setAuthModalMode('signin'); setAuthModalOpen(true); }}
          onOpenProfile={() => { setAuthModalMode('profile'); setAuthModalOpen(true); }}
          onLogout={handleLogout}
          onContinueAsGuest={handleContinueAsGuest}
        />

        <main className="main-content-area">
          {activeTab === 'landing' && (
            <LandingPage
              onStartAssessment={() => {
                setActiveTab('assessment');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onOpenLogin={dashboardProps.onOpenLogin}
              isSignedIn={Boolean(user && !user.isGuest)}
              onOpenAidOptions={() => {
                setActiveTab('subsidies');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          )}

          {dashboardMounted && (
            <div style={{ display: activeTab === 'dashboard' ? 'block' : 'none' }}>
              <RecoveryDashboard
                key={user?.id || user?.user_id || 'guest'}
                {...dashboardProps}
                refreshSignal={dashboardRefresh}
              />
            </div>
          )}

          <div style={{ display: activeTab === 'assessment' ? 'block' : 'none' }}>
            <DamageAssessmentForm
              user={user}
              onSelectSubsidyForApplication={handleSelectSubsidyForApplication}
              onViewReliefOptions={() => setActiveTab('subsidies')}
              onViewDashboard={() => {
                dashboardScroll.current = 0;
                setDashboardRefresh((version) => version + 1);
                setActiveTab('dashboard');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          </div>

          <div style={{ display: activeTab === 'subsidies' ? 'block' : 'none' }}>
            <SubsidyCatalog
              onSelectSubsidyForApplication={handleSelectSubsidyForApplication}
            />
          </div>

          <div style={{ display: activeTab === 'application' ? 'block' : 'none' }}>
            <OfficialApplicationView
              key={applicationFormVersion}
              initialData={selectedApplicationData}
              user={user}
              onBack={() => setActiveTab(selectedApplicationData?.returnTab || 'subsidies')}
              onSavedSuccess={() => {
                // Refresh the dashboard's data quietly; it stays mounted so the case,
                // scroll position and everything else are kept as they were left.
                setDashboardRefresh((version) => version + 1);
              }}
            />
          </div>

          {activeTab === 'saved' && (
            <SavedApplicationsList
              onSelectApplication={handleSelectSavedApplication}
              user={user}
            />
          )}

          {activeTab === 'cases' && (
            <RecoveryCaseWorkspace
              key={user?.id || user?.user_id || 'guest'}
              user={user}
              initialCaseId={workflowCaseId}
              onOpenLogin={() => { setAuthModalMode('signin'); setAuthModalOpen(true); }}
              onStartAssessment={() => setActiveTab('assessment')}
              onPrepareApplication={handlePrepareApplicationFromCase}
              onApplyToProgram={handleApplyToProgramFromCase}
              onOpenApplication={handleSelectCaseRelatedApplication}
              onNavigateToWorkflow={handleNavigateToCaseWorkflow}
            />
          )}

          {activeTab === 'aid' && (
            <AidLedger
              user={user}
              initialCaseId={workflowCaseId}
              onOpenLogin={() => { setAuthModalMode('signin'); setAuthModalOpen(true); }}
              onAidChanged={() => setDashboardRefresh((version) => version + 1)}
            />
          )}

        </main>

        <Footer
          compact={activeTab === 'assessment'}
          onNavigate={(tab) => { setWorkflowCaseId(''); setActiveTab(tab); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
        />
      </div>

      <AuthModal
        isOpen={authModalOpen && unverifiedEmail === null}
        onClose={() => setAuthModalOpen(false)}
        onAuth={handleAuth}
        onGoogleAuth={handleGoogleAuth}
        googleAuthReady={firebaseAuthReady}
        onPasswordReset={handlePasswordReset}
        onProfileUpdate={handleProfileUpdate}
        onDeleteAccount={handleDeleteAccount}
        onContinueAsGuest={handleContinueAsGuest}
        user={user}
        initialMode={authModalMode}
      />
    </div>
  );
}
