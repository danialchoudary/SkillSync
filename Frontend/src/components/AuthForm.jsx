import React, { useState } from 'react';
import { useDispatch } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { register, login } from '../features/auth/authSlice';
import RoleToggle from './AuthForm/RoleToggle';
import JobSeekerFields from './AuthForm/JobSeekerFields';
import RecruiterFields from './AuthForm/RecruiterFields';
import EmailField from './AuthForm/EmailField';
import PasswordField from './AuthForm/PasswordField';
import ConfirmPasswordField from './AuthForm/ConfirmPasswordField';
import ErrorMessage from './AuthForm/ErrorMessage';
import SubmitButton from './AuthForm/SubmitButton';

export default function AuthForm({ type = 'login', onSubmit, loading, error, onErrorClose, demoAccounts = [] }) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const [role, setRole] = useState('jobseeker');
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    name: '',
    skills: '',
    experience: '',
    resumeLink: '',
    recruiterName: '',
    companyName: '',
    companyAddress: '',
    companyWebsite: '',
    confirmPassword: '',
    email: '',
    password: '',
    rememberMe: false,
  });
  const [passwordError, setPasswordError] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [emailValid, setEmailValid] = useState(null);

  const emailRegex = /^[^\s@]+@[^\s@]+$/;

  const handleEmailChange = e => {
    const value = e.target.value;
    setForm({ ...form, email: value });
    setEmailValid(value.length === 0 ? null : emailRegex.test(value));
  };

  const handleChange = e => {
    if (e.target.name === 'email') {
      handleEmailChange(e);
    } else {
      setForm({ ...form, [e.target.name]: e.target.value });
    }
  };

  const handleSubmit = async e => {
    e.preventDefault();
    setPasswordError('');
    setSubmitting(true);

    try {
      let data;
      if (type === 'register') {
        if (form.password !== form.confirmPassword) {
          setPasswordError('Passwords do not match');
          return;
        }
        if (role === 'jobseeker') {
          data = {
            name: form.name,
            email: form.email,
            password: form.password,
            skills: form.skills.split(',').map(s => s.trim()).filter(Boolean),
            experience: form.experience,
            resumeLink: form.resumeLink,
            role: 'jobseeker',
          };
        } else {
          data = {
            recruiterName: form.recruiterName,
            email: form.email,
            password: form.password,
            confirmPassword: form.confirmPassword,
            companyName: form.companyName,
            companyAddress: form.companyAddress,
            companyWebsite: form.companyWebsite,
            role: 'recruiter',
          };
        }

        await dispatch(register(data)).unwrap();
        // Upon successful registration, authSlice updates user state and Register.jsx will handle navigation
      } else {
        data = {
          email: form.email,
          password: form.password,
          rememberMe: form.rememberMe,
        };

        await dispatch(login(data)).unwrap();
        // Same logic, Login.jsx handles navigation on successful user state update
      }
    } finally {
      setSubmitting(false);
    }
  };

  const applyDemoCredentials = (account) => {
    setPasswordError('');
    setForm((prev) => ({
      ...prev,
      email: account.email,
      password: account.password,
      rememberMe: true,
    }));
    setEmailValid(emailRegex.test(account.email));
    if (typeof onErrorClose === 'function') {
      onErrorClose();
    }
  };

  const loginWithDemoAccount = async (account) => {
    if (type !== 'login') return;

    applyDemoCredentials(account);
    setSubmitting(true);

    try {
      await dispatch(
        login({
          email: account.email,
          password: account.password,
          rememberMe: true,
        })
      ).unwrap();
    } catch {
      // The auth slice already stores and displays login errors.
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6 w-full animate-in fade-in duration-500">
      {type === 'login' && demoAccounts.length > 0 && (
        <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-secondary)] p-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[11px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">Demo Access</h3>
            <span className="text-[10px] text-[var(--color-text-tertiary)]">Portfolio mode</span>
          </div>
          <div className="mt-3 space-y-3">
            {demoAccounts.map((account) => (
              <div key={account.key} className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[var(--color-text-primary)]">{account.label}</p>
                    <p className="text-[11px] text-[var(--color-text-secondary)] mt-1 break-all">Email: {account.email}</p>
                    <p className="text-[11px] text-[var(--color-text-secondary)] break-all">Password: {account.password}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => loginWithDemoAccount(account)}
                    disabled={submitting}
                    className="shrink-0 rounded-md px-2.5 py-1.5 text-[11px] font-semibold bg-[var(--color-accent)] text-white hover:bg-[var(--color-accent-hover)] transition-colors"
                  >
                    Auto-fill + Login
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {type === 'register' && (
        <RoleToggle role={role} setRole={setRole} />
      )}

      {type === 'register' && (
        <div className="space-y-4 py-2 border-y border-[var(--color-border)]/50">
          {role === 'jobseeker' ? (
            <JobSeekerFields form={form} handleChange={handleChange} />
          ) : (
            <RecruiterFields form={form} handleChange={handleChange} />
          )}
        </div>
      )}

      <div className="space-y-4">
        {type === 'login' && (
          <div className="flex items-center gap-2 mb-4">
            <div className="w-1 h-4 bg-[var(--color-accent)] rounded-full"></div>
            <h3 className="text-[11px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider">Account Access</h3>
          </div>
        )}

        <div className="space-y-4">
          <EmailField value={form.email} onChange={handleChange} emailValid={emailValid} />
          <PasswordField value={form.password} onChange={handleChange} showPassword={showPassword} setShowPassword={setShowPassword} />
          {type === 'register' && (
            <ConfirmPasswordField value={form.confirmPassword} onChange={handleChange} showPassword={showPassword} setShowPassword={setShowPassword} />
          )}
        </div>
      </div>

      <div className="space-y-4">
        <div className="space-y-1">
          <ErrorMessage error={passwordError} />
          <ErrorMessage error={error} onClose={onErrorClose} />
        </div>

        {type === 'login' && (
          <div className="flex items-center justify-between px-1">
            <label className="flex items-center gap-2 cursor-pointer group">
              <input
                id="remember-me"
                name="remember-me"
                type="checkbox"
                checked={form.rememberMe || false}
                onChange={(e) => setForm({ ...form, rememberMe: e.target.checked })}
                className="w-4 h-4 rounded border-[var(--color-border)] text-[var(--color-accent)] focus:ring-[var(--color-accent)]/20 transition-all cursor-pointer"
              />
              <span className="text-xs font-bold text-[var(--color-text-secondary)] group-hover:text-[var(--color-text-primary)] transition-colors">Keep me signed in</span>
            </label>
          </div>
        )}
      </div>

      <SubmitButton loading={submitting} type={type} />
    </form>
  );
}
