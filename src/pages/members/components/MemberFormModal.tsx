// src/pages/members/components/MemberFormModal.tsx
import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, RotateCcw, X, Users, AlertCircle } from 'lucide-react';
import {
  validateMemberForm,
  hasMemberFormErrors,
  type MemberFormErrors,
} from '../../../lib/memberValidation';

interface MemberFormModalProps {
  isEditing: boolean;
  formMemberId: string;
  setFormMemberId: (id: string) => void;
  formFullName: string;
  setFormFullName: (val: string) => void;
  formPhone: string;
  setFormPhone: (val: string) => void;
  formEmail: string;
  setFormEmail: (val: string) => void;
  formPlan: string;
  setFormPlan: (val: string) => void;
  formExpiryDate: string;
  setFormExpiryDate: (val: string) => void;
  formStatus: 'Active' | 'Expires Soon' | 'Expired' | 'Suspended';
  setFormStatus: (val: any) => void;
  formImageUrl: string;
  saving: boolean;
  uploading: boolean;
  onFileUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onSave: (e: React.FormEvent) => void;
  onClose: () => void;
  generateMemberId: () => string;
}

export const MemberFormModal: React.FC<MemberFormModalProps> = ({
  isEditing,
  formMemberId,
  setFormMemberId,
  formFullName,
  setFormFullName,
  formPhone,
  setFormPhone,
  formEmail,
  setFormEmail,
  formPlan,
  setFormPlan,
  formExpiryDate,
  setFormExpiryDate,
  formStatus,
  setFormStatus,
  formImageUrl,
  saving,
  uploading,
  onFileUpload,
  onSave,
  onClose,
  generateMemberId,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [errors, setErrors] = useState<MemberFormErrors>({});

  const clearFieldError = (field: keyof MemberFormErrors) => {
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const errorTextClass =
    'flex items-center gap-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 mt-1';

  const getInputClass = (hasError?: string, extra = '') =>
    `w-full p-2.5 border rounded-xl bg-(--bg-page) text-slate-900 dark:text-white outline-none transition-colors ${
      hasError
        ? 'border-rose-500 focus:border-rose-500 ring-1 ring-rose-500/20'
        : 'border-slate-200 dark:border-white/10 focus:border-(--color-primary)'
    } ${extra}`.trim();

  return createPortal(
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving && !uploading) {
          onClose();
        }
      }}
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-md animate-fade-in font-body text-xs text-(--color-text)"
    >
      <form
        noValidate
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          const normalized = formFullName.trim().replace(/\s+/g, ' ').toUpperCase();
          if (normalized !== formFullName) {
            setFormFullName(normalized);
          }

          const nextErrors = validateMemberForm({
            memberId: formMemberId,
            fullName: normalized,
            phone: formPhone,
            email: formEmail,
            expiryDate: formExpiryDate,
          });

          if (hasMemberFormErrors(nextErrors)) {
            setErrors(nextErrors);
            return;
          }

          setErrors({});
          onSave(e);
        }}
        className="relative modal-readable-surface bg-white dark:bg-[#17191c] text-slate-900 dark:text-slate-100 border border-slate-300/90 dark:border-slate-700/80 rounded-3xl w-full max-w-lg shadow-2xl max-h-[90vh] flex flex-col overflow-hidden"
      >
        <div className="px-6 md:px-8 pt-5 pb-3 flex justify-between items-center border-b border-slate-200 dark:border-white/10 shrink-0">
          <h3 className="text-sm font-heading font-black text-slate-900 dark:text-white uppercase tracking-widest">
            {isEditing ? 'EDIT MEMBER PROFILE' : 'ENROLL NEW MEMBER'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-8 h-8 flex items-center justify-center rounded-full aspect-square p-0 bg-slate-100 dark:bg-neutral-900 border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-6 md:px-8 py-4 space-y-4">

        {/* Profile Image Frame */}
        <div className="flex flex-col items-center gap-3 animate-fade-in">
          <div className="relative w-20 h-20 rounded-2xl border border-slate-200 dark:border-white/10 overflow-hidden bg-slate-100 dark:bg-neutral-900 flex items-center justify-center shadow-inner">
            {formImageUrl ? (
              <img
                src={formImageUrl}
                alt=""
                className="w-full h-full object-cover"
              />
            ) : (
              <Users className="w-8 h-8 text-slate-400" />
            )}
            {uploading && (
              <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                <Loader2 className="w-5 h-5 text-white animate-spin" />
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="text-[10px] font-heading tracking-wider uppercase text-(--color-primary-light) font-bold bg-(--color-primary)/10 px-3 py-1 rounded-xl hover:bg-(--color-primary)/20 cursor-pointer border-none"
          >
            Upload Photo
          </button>
          <input
            type="file"
            ref={fileInputRef}
            onChange={onFileUpload}
            accept="image/*"
            className="hidden"
          />
        </div>

        {/* Grid Fields */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-left text-xs font-semibold">
          <div className="space-y-1 sm:col-span-2">
            <label
              htmlFor="member-form-id"
              className="text-slate-400 font-bold block uppercase text-[10px]"
            >
              Member Code ID
            </label>
            <div className="flex gap-2">
              <input
                id="member-form-id"
                type="text"
                value={formMemberId}
                onChange={(e) => {
                  setFormMemberId(e.target.value);
                  clearFieldError('memberId');
                }}
                aria-invalid={Boolean(errors.memberId)}
                aria-describedby={errors.memberId ? 'member-form-id-err' : undefined}
                autoComplete="off"
                spellCheck={false}
                autoCorrect="off"
                className={getInputClass(errors.memberId, 'flex-1 font-mono')}
              />
              <button
                type="button"
                onClick={() => {
                  setFormMemberId(generateMemberId());
                  clearFieldError('memberId');
                }}
                className="w-10 h-10 flex items-center justify-center border border-slate-200 dark:border-white/10 rounded-full aspect-square p-0 hover:bg-slate-200 dark:hover:bg-neutral-800 text-slate-500 cursor-pointer bg-transparent shrink-0"
                title="Regenerate ID"
                aria-label="Regenerate ID"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </div>
            {errors.memberId && (
              <p id="member-form-id-err" role="alert" className={errorTextClass}>
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{errors.memberId}</span>
              </p>
            )}
          </div>

          <div className="space-y-1 sm:col-span-2">
            <label
              htmlFor="member-form-name"
              className="text-slate-400 font-bold block uppercase text-[10px]"
            >
              Full Name
            </label>
            <input
              id="member-form-name"
              type="text"
              maxLength={100}
              value={formFullName}
              onChange={(e) => {
                setFormFullName(e.target.value);
                clearFieldError('fullName');
              }}
              aria-invalid={Boolean(errors.fullName)}
              aria-describedby={errors.fullName ? 'member-form-name-err' : undefined}
              autoComplete="off"
              spellCheck={false}
              autoCorrect="off"
              className={getInputClass(errors.fullName, 'uppercase')}
              placeholder="e.g. DELA CRUZ, JUAN M."
            />
            {errors.fullName && (
              <p id="member-form-name-err" role="alert" className={errorTextClass}>
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{errors.fullName}</span>
              </p>
            )}
          </div>

          <div className="space-y-1">
            <label
              htmlFor="member-form-phone"
              className="text-slate-400 font-bold block uppercase text-[10px]"
            >
              Phone Number
            </label>
            <input
              id="member-form-phone"
              type="tel"
              maxLength={15}
              value={formPhone}
              onChange={(e) => {
                setFormPhone(e.target.value.replace(/\D/g, ''));
                clearFieldError('phone');
              }}
              aria-invalid={Boolean(errors.phone)}
              aria-describedby={errors.phone ? 'member-form-phone-err' : undefined}
              autoComplete="off"
              spellCheck={false}
              autoCorrect="off"
              className={getInputClass(errors.phone, 'font-mono')}
              placeholder="09171234567"
            />
            {errors.phone && (
              <p id="member-form-phone-err" role="alert" className={errorTextClass}>
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{errors.phone}</span>
              </p>
            )}
          </div>

          <div className="space-y-1">
            <label
              htmlFor="member-form-email"
              className="text-slate-400 font-bold block uppercase text-[10px]"
            >
              Email Address
            </label>
            <input
              id="member-form-email"
              type="email"
              maxLength={254}
              value={formEmail}
              onChange={(e) => {
                setFormEmail(e.target.value);
                clearFieldError('email');
              }}
              aria-invalid={Boolean(errors.email)}
              aria-describedby={errors.email ? 'member-form-email-err' : undefined}
              autoComplete="off"
              spellCheck={false}
              autoCorrect="off"
              className={getInputClass(errors.email)}
              placeholder="name@email.com"
            />
            {errors.email && (
              <p id="member-form-email-err" role="alert" className={errorTextClass}>
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{errors.email}</span>
              </p>
            )}
          </div>

          <div className="space-y-1">
            <label
              htmlFor="member-form-plan"
              className="text-slate-400 font-bold block uppercase text-[10px]"
            >
              Membership Plan
            </label>
            <select
              id="member-form-plan"
              value={formPlan}
              onChange={(e) => setFormPlan(e.target.value)}
              className="w-full p-2.5 border border-slate-200 dark:border-white/10 rounded-xl bg-(--bg-page) text-slate-900 dark:text-white outline-none cursor-pointer font-bold"
            >
              <option value="Monthly Plan">Monthly Plan</option>
              <option value="Regular Pass">Regular Pass</option>
              <option value="VIP Yearly Plan">VIP Yearly Plan</option>
              <option value="Weekly Pass">Weekly Pass</option>
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="member-form-expiry"
              className="text-slate-400 font-bold block uppercase text-[10px]"
            >
              Plan Expiration Date
            </label>
            <input
              id="member-form-expiry"
              type="date"
              value={formExpiryDate}
              onChange={(e) => {
                setFormExpiryDate(e.target.value);
                clearFieldError('expiryDate');
              }}
              aria-invalid={Boolean(errors.expiryDate)}
              aria-describedby={errors.expiryDate ? 'member-form-expiry-err' : undefined}
              className={getInputClass(errors.expiryDate, 'font-bold font-mono')}
            />
            {errors.expiryDate && (
              <p id="member-form-expiry-err" role="alert" className={errorTextClass}>
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{errors.expiryDate}</span>
              </p>
            )}
          </div>

          <div className="space-y-1 sm:col-span-2">
            <label
              htmlFor="member-form-status"
              className="text-slate-400 font-bold block uppercase text-[10px]"
            >
              System Status
            </label>
            <select
              id="member-form-status"
              value={formStatus}
              onChange={(e) => setFormStatus(e.target.value)}
              className="w-full p-2.5 border border-slate-200 dark:border-white/10 rounded-xl bg-(--bg-page) text-slate-900 dark:text-white outline-none cursor-pointer font-bold"
            >
              <option value="Active">Active</option>
              <option value="Expires Soon">Expires Soon</option>
              <option value="Expired">Expired</option>
              <option value="Suspended">Suspended</option>
            </select>
          </div>
        </div>
        </div>

        <div className="px-6 md:px-8 py-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom,0px))] sm:pb-4 border-t border-slate-200 dark:border-white/10 bg-white/95 dark:bg-[#17191c]/95 flex gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-3 border border-slate-300 dark:border-white/15 bg-slate-100 dark:bg-neutral-900 text-slate-700 dark:text-slate-200 rounded-xl font-heading text-[10px] tracking-wider uppercase cursor-pointer hover:bg-slate-200 dark:hover:bg-neutral-800 font-bold"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || uploading}
            className="flex-1 py-3 bg-(--color-primary) hover:bg-(--color-primary-hover) text-white rounded-xl font-heading text-[10px] tracking-wider uppercase cursor-pointer font-bold flex items-center justify-center gap-1.5 shadow-md animate-fade-in border-none transition-colors"
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Save Parameters
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
};
