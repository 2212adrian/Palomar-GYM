// src/pages/system/UserManagement.tsx
import React, { useState, useRef, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuthStore } from '../../stores/authStore';
import { useModalDraftStore } from '../../stores/useModalDraftStore';
import { supabase } from '../../lib/supabase/client';
import { logAudit } from '../../lib/supabase/audit';
import { useResponsiveItemsPerPage } from '../../lib/useResponsiveItemsPerPage';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { Table } from '../../components/ui/Table';
import type { Column } from '../../components/ui/Table';
import { toast } from 'react-toastify';
import { AvatarImage, compressImage } from './PersonalAccount';
import { ImageZoomModal } from '../scanner/ImageZoomModal';
import { SUPERADMIN_EMAIL } from '../../constants/auth';
import { buildAppUrl } from '../../lib/appUrl';
import {
  Loader2,
  Trash2,
  ShieldAlert,
  Edit3,
  KeyRound,
  ShieldCheck,
  Camera,
  User,
  Mail,
  UserCheck,
  Eye,
  EyeOff,
  Copy,
  Check,
  Sparkles,
  History,
  Calendar,
  Search,
  RefreshCw,
} from 'lucide-react';
import { triggerHapticButton, triggerHapticFormSuccess } from '../../lib/hapticsService';

interface DraftChange {
  role?: 'admin' | 'staff';
  status?: 'active' | 'disabled' | 'inactive';
}

interface CreatedAccountInfo {
  name: string;
  loginId: string;
  password?: string;
  role: string;
  isLocal: boolean;
}

export const UserManagement: React.FC = () => {
  const { user, profile, onlineUserIds } = useAuthStore();
  const userRole = profile?.role || user?.app_metadata?.role || 'staff';

  // ─── Superadmin identity resolution (Dynamic ENV, Constant, & DB config) ──
  const [dbSuperAdminEmail, setDbSuperAdminEmail] = useState<string>('');

  useEffect(() => {
    supabase
      .from('system_config')
      .select('value')
      .eq('key', 'superadmin_email')
      .maybeSingle()
      .then(({ data }) => {
        if (data?.value) {
          const clean = String(data.value).replace(/^"|"$/g, '').trim().toLowerCase();
          if (clean) setDbSuperAdminEmail(clean);
        }
      });
  }, []);

  const envSuperAdminEmail = (
    import.meta.env.VITE_SUPERADMIN_EMAIL || SUPERADMIN_EMAIL || ''
  )
    .trim()
    .toLowerCase();

  const isEmailSuperAdmin = (emailCandidate?: string | null) => {
    if (!emailCandidate) return false;
    const clean = emailCandidate.trim().toLowerCase();
    if (envSuperAdminEmail && clean === envSuperAdminEmail) return true;
    if (dbSuperAdminEmail && clean === dbSuperAdminEmail) return true;
    if (SUPERADMIN_EMAIL && clean === SUPERADMIN_EMAIL) return true;
    return false;
  };

  const viewerEmail = (user?.email || '').trim().toLowerCase();
  const viewerIsSuperAdmin = Boolean(
    viewerEmail && isEmailSuperAdmin(viewerEmail)
  );

  const isAdmin = userRole === 'admin' || viewerIsSuperAdmin;

  // Profiles list directories state
  const [usersList, setUsersList] = useState<any[]>([]);
  const [isLoadingUsers, setIsLoadingUsers] = useState(true);
  const [isDeletingUser, setIsDeletingUser] = useState<string | null>(null);
  const [isSendingReset, setIsSendingReset] = useState<string | null>(null);

  // Edit User Profile (Username & Avatar) Modal states
  const [isEditProfileModalOpen, setIsEditProfileModalOpen] = useState(false);
  const [editTargetUser, setEditTargetUser] = useState<any | null>(null);
  const [editUsername, setEditUsername] = useState('');
  const [editAvatarFile, setEditAvatarFile] = useState<File | null>(null);
  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState<string | null>(null);
  const [removeExistingAvatar, setRemoveExistingAvatar] = useState(false);
  const [isSavingUser, setIsSavingUser] = useState(false);
  const editFileInputRef = useRef<HTMLInputElement>(null);

  // Local draft changes state
  const [drafts, setDrafts] = useState<Record<string, DraftChange>>({});
  const [isSaving, setIsSaving] = useState(false);

  // ─── Pre-Register User Modal states (Dual Options: Email vs Non-Email) ───
  const location = useLocation();
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [accountType, setAccountType] = useState<'email' | 'noemail'>('email');
  const [newUserName, setNewUserName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [newUserRole, setNewUserRole] = useState<'admin' | 'staff'>('staff');
  const [newUserAvatar, setNewUserAvatar] = useState<File | null>(null);
  const [isCreatingUser, setIsCreatingUser] = useState(false);
  const modalFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isCreateModalOpen) return;
    useModalDraftStore.getState().setDraft(location.pathname, 'user-pre-register', {
      accountType,
      newUserName,
      newUserEmail,
      newUserPassword,
      newUserRole,
    });
  }, [isCreateModalOpen, location.pathname, accountType, newUserName, newUserEmail, newUserPassword, newUserRole]);

  useEffect(() => {
    if (!isEditProfileModalOpen || !editTargetUser?.id) return;
    useModalDraftStore.getState().setDraft(location.pathname, `user-edit:${editTargetUser.id}`, {
      editUsername,
      removeExistingAvatar,
    });
  }, [isEditProfileModalOpen, editTargetUser?.id, location.pathname, editUsername, removeExistingAvatar]);

  // Quick filter state
  const [activeFilter, setActiveFilter] = useState<
    'all' | 'admin' | 'staff' | 'online' | 'offline' | 'pending' | 'disabled'
  >('all');
  const [mobileSearch, setMobileSearch] = useState<string>('');

  // Zoom Image & Full User Details Modal states
  const [zoomImage, setZoomImage] = useState<{
    url: string;
    title: string;
  } | null>(null);
  const [selectedUserDetail, setSelectedUserDetail] = useState<any | null>(
    null
  );
  const [userAuditLogs, setUserAuditLogs] = useState<any[]>([]);
  const [isLoadingUserLogs, setIsLoadingUserLogs] = useState(false);
  const [userAuditSearch, setUserAuditSearch] = useState('');

  // Credential Handover Modal state
  const [createdAccount, setCreatedAccount] = useState<CreatedAccountInfo | null>(null);
  const [hasCopiedCredentials, setHasCopiedCredentials] = useState(false);

  // Deletion Modal fields
  const [isDeleteModalOpen, setDeleteModalOpen] = useState<boolean>(false);
  const [deleteTargetUser, setDeleteTargetUser] = useState<any | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState<string>('');

  const fetchUserAuditLogs = async (targetUser: any) => {
    if (!targetUser?.id) return;
    try {
      setIsLoadingUserLogs(true);
      const cleanName = String(targetUser.username || '')
        .replace(/["',()\\*]/g, '')
        .trim();
      const query = supabase
        .from('audit_logs')
        .select('id, user_id, actor_username, action, target_id, details, created_at')
        .order('created_at', { ascending: false })
        .limit(100);

      const { data, error } = cleanName
        ? await query.or(
            `user_id.eq.${targetUser.id},actor_username.eq."${cleanName}"`
          )
        : await query.eq('user_id', targetUser.id);

      if (error) throw error;
      setUserAuditLogs(data || []);
    } catch (err) {
      console.warn('Failed to load user audit logs:', err);
      setUserAuditLogs([]);
    } finally {
      setIsLoadingUserLogs(false);
    }
  };

  const handleOpenUserDetail = (targetUser: any) => {
    setSelectedUserDetail(targetUser);
    setUserAuditSearch('');
    setUserAuditLogs([]);
    fetchUserAuditLogs(targetUser);
  };

  const fetchUsers = async () => {
    if (!isAdmin) return;
    try {
      setIsLoadingUsers(true);
      const { data, error } = await supabase
        .from('profiles')
        .select('id, username, email, role, status, avatar_url, created_at, updated_at')
        .order('username', { ascending: true });

      if (error) throw error;
      setUsersList(data || []);
    } catch (err: any) {
      console.warn('Failed to retrieve system profiles:', err);
    } finally {
      setIsLoadingUsers(false);
    }
  };

  useEffect(() => {
    if (!isAdmin) return;
    fetchUsers();

    if (user?.id && profile?.status === 'pending') {
      supabase
        .rpc('activate_own_profile')
        .then(() => {
          useAuthStore.setState((state) => ({
            profile: state.profile
              ? { ...state.profile, status: 'active' }
              : null,
          }));
          fetchUsers();
        });
    }

    const channelId = Date.now();
    let directoryDebounceTimer: ReturnType<typeof setTimeout> | null = null;
    const directoryChannel = supabase
      .channel(`profiles-directory-sync-${channelId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'profiles' },
        () => {
          if (directoryDebounceTimer) clearTimeout(directoryDebounceTimer);
          directoryDebounceTimer = setTimeout(() => {
            directoryDebounceTimer = null;
            fetchUsers();
          }, 1500);
        }
      )
      .subscribe();

    return () => {
      if (directoryDebounceTimer) clearTimeout(directoryDebounceTimer);
      supabase.removeChannel(directoryChannel);
    };
  }, [isAdmin, user?.id]);

  const isDirty = Object.keys(drafts).length > 0;

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent('settings-dirty-state', {
        detail: { isDirty, isSaving },
      })
    );
  }, [isDirty, isSaving]);

  useEffect(() => {
    return () => {
      window.dispatchEvent(
        new CustomEvent('settings-dirty-state', {
          detail: { isDirty: false, isSaving: false },
        })
      );
    };
  }, []);

  const handleSaveAllDrafts = async (
    currentDrafts: Record<string, DraftChange>
  ) => {
    const keys = Object.keys(currentDrafts);
    if (keys.length === 0) return;

    try {
      setIsSaving(true);
      const updatePromises = keys.map(async (id) => {
        const draft = currentDrafts[id];
        const target = usersList.find((u) => u.id === id);
        if (!target) return;

        const payload: Record<string, any> = {};
        if (draft.role !== undefined) payload.role = draft.role;
        if (draft.status !== undefined) {
          // Database enum public.user_status is ('active', 'pending', 'inactive')
          // Map UI 'disabled' to DB 'inactive' to prevent invalid input value error
          payload.status = draft.status === 'disabled' ? 'inactive' : draft.status;
        }

        const { error } = await supabase
          .from('profiles')
          .update(payload)
          .eq('id', id);

        if (error) throw error;

        const auditChanges = [];
        if (draft.role !== undefined && draft.role !== target.role) {
          auditChanges.push(`Role: "${target.role}" -> "${draft.role}"`);
        }
        if (draft.status !== undefined && draft.status !== target.status) {
          auditChanges.push(
            `Status: "${target.status || 'active'}" -> "${draft.status}"`
          );
        }

        await logAudit(
          'USER_STATUS_TOGGLED',
          `Modified staff credentials for "${target.username}" (${target.email}): ${auditChanges.join(', ')}.`,
          id
        );
      });

      await Promise.all(updatePromises);
      toast.success(`Successfully saved edits for ${keys.length} accounts.`);
      setDrafts({});
      fetchUsers();
    } catch (err: any) {
      toast.error(err.message || 'Failed to save edits.');
    } finally {
      setIsSaving(false);
    }
  };

  useEffect(() => {
    const handleSaveTrigger = () => {
      handleSaveAllDrafts(drafts);
    };
    window.addEventListener('trigger-rates-save', handleSaveTrigger);
    return () =>
      window.removeEventListener('trigger-rates-save', handleSaveTrigger);
  }, [drafts, usersList]);

  useEffect(() => {
    const handleCancelTrigger = () => {
      setDrafts({});
      toast.info('Changes discarded.');
    };
    window.addEventListener('trigger-rates-cancel', handleCancelTrigger);
    return () =>
      window.removeEventListener('trigger-rates-cancel', handleCancelTrigger);
  }, []);

  const handleCreateUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newUserName.trim();

    if (!cleanName) {
      toast.error('User name / Display identity is required.');
      return;
    }

    let finalEmail = '';
    let finalPassword = '';

    if (accountType === 'email') {
      finalEmail = newUserEmail.trim().toLowerCase();
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(finalEmail) || finalEmail.endsWith('.noemail')) {
        toast.error(
          'Please enter a valid, standard email address for email-based registration.'
        );
        return;
      }
      finalPassword =
        Math.random().toString(36).slice(-10) +
        'A1!' +
        Date.now().toString().slice(-4);
    } else {
      // Non-email / Local format: uses username@palomargym.noemail
      const cleanSlug = cleanName.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (!cleanSlug) {
        toast.error('Username must contain letters or numbers.');
        return;
      }
      finalEmail = `${cleanSlug}@palomargym.noemail`;

      if (!newUserPassword || newUserPassword.length < 6) {
        toast.error(
          'Initial password must be at least 6 characters long for local accounts.'
        );
        return;
      }
      finalPassword = newUserPassword;
    }

    try {
      setIsCreatingUser(true);

      const { data, error } = await supabase.rpc('admin_register_user', {
        new_email: finalEmail,
        new_password: finalPassword,
        new_name: cleanName,
        new_role: newUserRole,
      });

      if (error) throw error;

      const registeredUserId = data?.id || data?.user_id || data;

      await logAudit(
        'USER_PRE_REGISTERED',
        `Pre-registered user "${cleanName}" (${finalEmail}) with role "${newUserRole}".`,
        registeredUserId
      );

      if (accountType === 'email') {
        const { error: resendError } = await supabase.auth.resend({
          type: 'signup',
          email: finalEmail,
          options: {
            emailRedirectTo: buildAppUrl('/confirm-signup'),
          },
        });

        if (resendError) {
          console.warn(
            'SMTP confirmation dispatch bypassed:',
            resendError.message
          );
          toast.info(
            `Account registered, but verification email could not be sent: ${resendError.message}`
          );
        } else {
          toast.success(
            `Pre-registration successful! Verification email sent to ${finalEmail}`
          );
        }
      } else {
        toast.success(
          `Local account created for "${cleanName}"! (ID: ${finalEmail})`
        );
      }

      if (newUserAvatar && registeredUserId) {
        try {
          const processedFile = await compressImage(
            newUserAvatar,
            100 * 1024
          ).catch(() => newUserAvatar);
          const fileExt = processedFile.name.split('.').pop() || 'jpg';
          const filePath = `${registeredUserId}/avatar-${Date.now()}.${fileExt}`;

          const { error: uploadError } = await supabase.storage
            .from('avatars')
            .upload(filePath, processedFile, {
              cacheControl: '3600',
              upsert: true,
            });

          if (uploadError) throw uploadError;

          await supabase
            .from('profiles')
            .update({ avatar_url: filePath })
            .eq('id', registeredUserId);
        } catch (avatarErr) {
          console.warn('Optional avatar photo upload skipped', avatarErr);
        }
      }

      triggerHapticFormSuccess();

      setCreatedAccount({
        name: cleanName,
        loginId: finalEmail,
        password: accountType === 'noemail' ? finalPassword : undefined,
        role: newUserRole,
        isLocal: accountType === 'noemail',
      });

      useModalDraftStore.getState().clearDraft(location.pathname, 'user-pre-register');
      setIsCreateModalOpen(false);
      setNewUserName('');
      setNewUserEmail('');
      setNewUserPassword('');
      setShowPassword(false);
      setNewUserRole('staff');
      setNewUserAvatar(null);

      fetchUsers();
    } catch (err: any) {
      const errMsg = err.message || '';
      if (
        errMsg.includes('users_email_partial_key') ||
        errMsg.includes('duplicate key value')
      ) {
        toast.error(
          'An account with this username or email already exists in the system.'
        );
      } else {
        toast.error(err.message || 'Failed to pre-register system user.');
      }
    } finally {
      setIsCreatingUser(false);
    }
  };

  const handleDeleteUserClick = (targetUser: any) => {
    if (targetUser.id === user?.id) {
      toast.error('You cannot delete your own session account.');
      return;
    }
    if (isSuperAdminAccount(targetUser) || isProtectedAdminAccount(targetUser)) {
      toast.error('Administrator accounts can only be deleted by the Superadmin.');
      return;
    }
    setDeleteTargetUser(targetUser);
    setDeleteConfirmText('');
    setDeleteModalOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTargetUser) return;

    try {
      setIsDeletingUser(deleteTargetUser.id);

      if (deleteTargetUser.avatar_url) {
        const cleanPath = deleteTargetUser.avatar_url.includes('/avatars/')
          ? deleteTargetUser.avatar_url.split('/avatars/').pop()
          : deleteTargetUser.avatar_url;

        if (cleanPath) {
          const { error: storageError } = await supabase.storage
            .from('avatars')
            .remove([cleanPath]);

          if (storageError) {
            console.warn(
              'Optional avatar storage cleanup skipped:',
              storageError.message
            );
          }
        }
      }

      const { error } = await supabase.rpc('admin_delete_user', {
        target_user_id: deleteTargetUser.id,
      });

      if (error) throw error;

      await logAudit(
        'USER_DELETED',
        `Permanently deleted staff/admin account "${deleteTargetUser.email}".`,
        deleteTargetUser.id
      );

      toast.success(
        `Account for "${deleteTargetUser.username}" deleted successfully.`
      );
      setDeleteModalOpen(false);
      setDeleteTargetUser(null);
      setDeleteConfirmText('');
      fetchUsers();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete user.');
    } finally {
      setIsDeletingUser(null);
    }
  };

  const handleSendResetPassword = async (targetUser: any) => {
    const email = targetUser.email;
    if (!email || email.endsWith('@palomargym.noemail')) {
      toast.warn(
        `"${targetUser.username}" is a local username-only account and has no external email.`
      );
      return;
    }

    try {
      setIsSendingReset(targetUser.id);
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: buildAppUrl('/forgot-password'),
      });

      if (error) throw error;

      await logAudit(
        'ADMIN_PASSWORD_RESET_SENT',
        `Admin sent password reset link to "${email}" for user "${targetUser.username}".`,
        user?.id ?? undefined
      );

      toast.success(`Password reset link successfully sent to ${email}!`);
    } catch (err: any) {
      toast.error(err.message || 'Failed to send password reset email.');
    } finally {
      setIsSendingReset(null);
    }
  };

  const handleOpenEditProfile = (targetUser: any) => {
    if (isSuperAdminAccount(targetUser) || isProtectedAdminAccount(targetUser)) {
      toast.error('Administrator profiles can only be edited by the Superadmin.');
      return;
    }
    if (editTargetUser?.id !== targetUser.id && avatarPreviewUrl) {
      URL.revokeObjectURL(avatarPreviewUrl);
      setEditAvatarFile(null);
      setAvatarPreviewUrl(null);
    }
    const savedEditDraft = useModalDraftStore
      .getState()
      .getDraft<{ editUsername?: string; removeExistingAvatar?: boolean }>(
        location.pathname,
        `user-edit:${targetUser.id}`
      );
    setEditTargetUser(targetUser);
    setEditUsername(savedEditDraft?.editUsername ?? (targetUser.username || ''));
    setRemoveExistingAvatar(Boolean(savedEditDraft?.removeExistingAvatar));
    setIsEditProfileModalOpen(true);
  };

  const handleAvatarFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      toast.error('File exceeds the 8MB limit.');
      return;
    }
    if (avatarPreviewUrl) {
      URL.revokeObjectURL(avatarPreviewUrl);
    }
    setEditAvatarFile(file);
    setRemoveExistingAvatar(false);
    setAvatarPreviewUrl(URL.createObjectURL(file));
  };

  const handleSaveProfileChanges = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTargetUser) return;

    const targetEmail =
      editTargetUser.id === user?.id ? user?.email : editTargetUser.email;

    if (isSuperAdminRow(targetEmail)) {
      toast.error(
        'Superadmin credentials are permanently locked and must be configured in Personal Account.'
      );
      setIsEditProfileModalOpen(false);
      return;
    }

    if (isProtectedAdminAccount(editTargetUser)) {
      toast.error('Administrator profiles can only be modified by the Superadmin.');
      setIsEditProfileModalOpen(false);
      return;
    }

    const trimmed = editUsername.trim();
    if (trimmed.length < 3) {
      toast.error('Username must be at least 3 characters long.');
      return;
    }

    try {
      setIsSavingUser(true);
      let newAvatarPath = editTargetUser.avatar_url;
      let avatarChanged = false;

      // 1. Process Avatar Photo Changes
      if (editAvatarFile) {
        const processedFile = await compressImage(
          editAvatarFile,
          100 * 1024
        ).catch(() => editAvatarFile);
        const fileExt = processedFile.name.split('.').pop() || 'jpg';
        newAvatarPath = `${editTargetUser.id}/avatar-${Date.now()}.${fileExt}`;

        const { error: uploadError } = await supabase.storage
          .from('avatars')
          .upload(newAvatarPath, processedFile, {
            cacheControl: '3600',
            upsert: true,
          });

        if (uploadError) throw uploadError;

        if (editTargetUser.avatar_url) {
          const oldPath = editTargetUser.avatar_url.includes('/avatars/')
            ? editTargetUser.avatar_url.split('/avatars/').pop()
            : editTargetUser.avatar_url;
          if (oldPath) {
            await supabase.storage
              .from('avatars')
              .remove([oldPath])
              .catch(() => {});
          }
        }

        avatarChanged = true;
      } else if (removeExistingAvatar && editTargetUser.avatar_url) {
        const oldPath = editTargetUser.avatar_url.includes('/avatars/')
          ? editTargetUser.avatar_url.split('/avatars/').pop()
          : editTargetUser.avatar_url;
        if (oldPath) {
          await supabase.storage
            .from('avatars')
            .remove([oldPath])
            .catch(() => {});
        }
        newAvatarPath = null;
        avatarChanged = true;
      }

      // 2. Update Username if modified
      const usernameChanged =
        trimmed.toLowerCase() !== editTargetUser.username?.toLowerCase();

      if (usernameChanged) {
        const { error: rpcError } = await supabase.rpc(
          'admin_update_username',
          {
            target_user_id: editTargetUser.id,
            new_username: trimmed,
          }
        );

        if (rpcError) {
          const { error: fallbackError } = await supabase
            .from('profiles')
            .update({ username: trimmed })
            .eq('id', editTargetUser.id);

          if (fallbackError) throw fallbackError;
        }

        if (editTargetUser.email?.endsWith('@palomargym.noemail')) {
          const newSlug = trimmed.toLowerCase().replace(/[^a-z0-9]/g, '');
          if (newSlug) {
            const newLocalEmail = `${newSlug}@palomargym.noemail`;
            await supabase
              .from('profiles')
              .update({ email: newLocalEmail })
              .eq('id', editTargetUser.id);
          }
        }
      }

      // 3. Update Avatar URL in profiles table if modified
      if (avatarChanged) {
        const { error: profileError } = await supabase
          .from('profiles')
          .update({ avatar_url: newAvatarPath })
          .eq('id', editTargetUser.id);

        if (profileError) throw profileError;
      }

      const auditNotes = [];
      if (usernameChanged)
        auditNotes.push(
          `Username: "${editTargetUser.username}" -> "${trimmed}"`
        );
      if (avatarChanged)
        auditNotes.push(
          `Avatar: "${editTargetUser.avatar_url ? 'Existing Photo' : 'None'}" -> "${newAvatarPath ? 'New Profile Photo' : 'Removed'}"`
        );

      await logAudit(
        'ADMIN_EDIT_USER_PROFILE',
        `Admin updated profile for user "${editTargetUser.username}" (${editTargetUser.id}): ${auditNotes.join(', ')}.`,
        user?.id ?? undefined
      );

      toast.success(`Profile for "${trimmed}" updated successfully!`);
      if (editTargetUser?.id) {
        useModalDraftStore
          .getState()
          .clearDraft(location.pathname, `user-edit:${editTargetUser.id}`);
      }
      setIsEditProfileModalOpen(false);
      setEditTargetUser(null);
      setEditAvatarFile(null);
      setAvatarPreviewUrl(null);
      setRemoveExistingAvatar(false);
      fetchUsers();
    } catch (err: any) {
      console.error('Save profile error:', err);
      const msg = err.message || '';
      if (msg.includes('unique') || msg.includes('duplicate')) {
        toast.error('This username is already taken. Please choose another.');
      } else {
        toast.error(err.message || 'Failed to update profile.');
      }
    } finally {
      setIsSavingUser(false);
    }
  };

  const handleToggleUserStatus = (
    targetId: string,
    currentStatus: string,
    targetRole: string
  ) => {
    if (targetId === user?.id) {
      triggerHapticButton();
      toast.error('You cannot change your own account status.');
      return;
    }

    const targetObj = usersList.find((u) => u.id === targetId) || { role: targetRole };
    if (isProtectedAdminAccount(targetObj)) {
      triggerHapticButton();
      toast.error(
        'Administrator account statuses can only be modified by the Superadmin.'
      );
      return;
    }

    triggerHapticButton();

    setDrafts((prev) => {
      const draft = prev[targetId] || {};
      const targetUser = usersList.find((u) => u.id === targetId);
      const originalDbStatus = targetUser?.status || 'active';
      const originalNormalizedStatus =
        originalDbStatus === 'inactive' || originalDbStatus === 'disabled'
          ? 'disabled'
          : originalDbStatus;

      const effectiveCurrent = draft.status || currentStatus;
      const isCurrentlyDisabledOrPending =
        effectiveCurrent === 'disabled' ||
        effectiveCurrent === 'inactive' ||
        effectiveCurrent === 'pending';
      const nextStatus: 'active' | 'disabled' = isCurrentlyDisabledOrPending
        ? 'active'
        : 'disabled';

      const updatedDraft: DraftChange = { ...draft, status: nextStatus };

      if (
        updatedDraft.status === originalNormalizedStatus &&
        (updatedDraft.role === undefined ||
          updatedDraft.role === (targetUser?.role || 'staff'))
      ) {
        const { [targetId]: _, ...rest } = prev;
        return rest;
      }

      return { ...prev, [targetId]: updatedDraft };
    });
  };

  const handleToggleUserRole = (
    targetId: string,
    currentRole: 'admin' | 'staff'
  ) => {
    if (targetId === user?.id) {
      toast.error('You cannot change your own permission role.');
      return;
    }

    const targetObj = usersList.find((u) => u.id === targetId) || { role: currentRole };
    if (isProtectedAdminAccount(targetObj)) {
      toast.error('Administrator account roles can only be modified by the Superadmin.');
      return;
    }

    setDrafts((prev) => {
      const draft = prev[targetId] || {};
      const targetUser = usersList.find((u) => u.id === targetId);
      const originalRole = targetUser?.role || 'staff';

      const nextRole: 'admin' | 'staff' =
        (draft.role || currentRole) === 'admin' ? 'staff' : 'admin';

      const updatedDraft: DraftChange = { ...draft, role: nextRole };

      if (
        updatedDraft.role === originalRole &&
        (updatedDraft.status === undefined ||
          updatedDraft.status === (targetUser?.status || 'active'))
      ) {
        const { [targetId]: _, ...rest } = prev;
        return rest;
      }

      return { ...prev, [targetId]: updatedDraft };
    });
  };

  const generateRandomPassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
    let generated = '';
    for (let i = 0; i < 10; i++) {
      generated += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setNewUserPassword(generated);
    setShowPassword(true);
  };

  const handleCopyCredentials = () => {
    if (!createdAccount) return;
    const details = [
      `Palomar Gym Account Credentials:`,
      `Name: ${createdAccount.name}`,
      `Login ID: ${createdAccount.loginId}`,
      createdAccount.password ? `Initial Password: ${createdAccount.password}` : `Status: Verification link dispatched to email`,
      `Role: ${createdAccount.role.toUpperCase()}`,
    ].filter(Boolean).join('\n');

    navigator.clipboard.writeText(details).then(() => {
      setHasCopiedCredentials(true);
      toast.success('Credentials copied to clipboard!');
      setTimeout(() => setHasCopiedCredentials(false), 2500);
    });
  };

  const isSuperAdminAccount = (account?: any) => {
    if (!account) return false;
    const emailCandidate = (account.id === user?.id ? user?.email : account.email) || account.email;
    const cleanEmail = (emailCandidate || '').trim().toLowerCase();
    if (isEmailSuperAdmin(cleanEmail)) return true;
    if (typeof account.username === 'string' && account.username.trim().toUpperCase().includes('SUPERADMIN')) return true;
    if (typeof account.role === 'string' && account.role.trim().toUpperCase().includes('SUPERADMIN')) return true;
    return false;
  };

  const isSuperAdminRow = (rowEmail?: string | null) =>
    isEmailSuperAdmin(rowEmail);

  const isProtectedAdminAccount = (account?: any) => {
    if (!account) return false;
    if (viewerIsSuperAdmin) return false;
    const roleStr = String(account.role || '').toLowerCase().trim();
    return roleStr === 'admin' || roleStr === 'superadmin' || isSuperAdminAccount(account);
  };

  const systemUsers = usersList.filter((u) => {
    const email = (u.email || '').trim().toLowerCase();
    if (isEmailSuperAdmin(email)) return false;
    if (isSuperAdminAccount(u)) return false;
    const roleStr = String(u.role || '').toUpperCase();
    if (roleStr.includes('SUPERADMIN')) return false;
    const usernameStr = String(u.username || '').toUpperCase();
    if (usernameStr.includes('SUPERADMIN')) return false;
    return true;
  });

  const currentUserIncluded = systemUsers.some((u) => u.id === user?.id);
  if (!currentUserIncluded && profile) {
    const isSelfSuperAdmin =
      isSuperAdminAccount({ id: user?.id, email: user?.email, role: profile.role, username: profile.username }) ||
      isEmailSuperAdmin(user?.email) ||
      String(profile.role || '').toUpperCase().includes('SUPERADMIN') ||
      String(profile.username || '').toUpperCase().includes('SUPERADMIN');

    // Only include self if self is NOT superadmin
    if (!isSelfSuperAdmin) {
      systemUsers.unshift({
        id: user?.id,
        username: profile.username || 'Current User',
        role: profile.role,
        avatar_url: profile.avatar_url,
        email: user?.email,
        is_self: true,
      });
    }
  }

  const getComputedUserStatus = (
    u: any
  ): 'online' | 'offline' | 'pending' | 'disabled' => {
    const draft = drafts[u.id];
    const rawStatus =
      draft?.status !== undefined ? draft.status : u.status || 'pending';

    if (rawStatus === 'disabled' || rawStatus === 'inactive') {
      return 'disabled';
    }

    if (onlineUserIds.has(u.id) || u.id === user?.id) {
      return 'online';
    }

    if (rawStatus === 'pending') {
      return 'pending';
    }

    return 'offline';
  };

  const filteredUsers = systemUsers.filter((u) => {
    const draft = drafts[u.id];
    const effectiveRole = draft?.role || u.role || 'staff';
    const compStatus = getComputedUserStatus(u);

    if (activeFilter === 'admin') return effectiveRole === 'admin';
    if (activeFilter === 'staff') return effectiveRole === 'staff';
    if (activeFilter === 'online') return compStatus === 'online';
    if (activeFilter === 'offline') return compStatus === 'offline';
    if (activeFilter === 'pending') return compStatus === 'pending';
    if (activeFilter === 'disabled') return compStatus === 'disabled';
    return true;
  });

  const mobileDisplayUsers = React.useMemo(() => {
    if (!mobileSearch.trim()) return filteredUsers;
    const q = mobileSearch.trim().toLowerCase();
    return filteredUsers.filter((u) => {
      const uname = (u.username || '').toLowerCase();
      const umail = (u.email || '').toLowerCase();
      const urole = (u.role || '').toLowerCase();
      return uname.includes(q) || umail.includes(q) || urole.includes(q);
    });
  }, [filteredUsers, mobileSearch]);

  const columns: Column<any>[] = [
    {
      key: 'username',
      header: 'User Name',
      sortable: true,
      render: (u) => {
        const isSelfUser = u.id === user?.id;

        return (
          <div className="font-bold text-(--color-text) flex items-center gap-3">
            <div className="w-8 h-8 rounded-full overflow-hidden bg-(--bg-input) flex items-center justify-center text-xs border border-(--border-color) shrink-0">
              <AvatarImage
                src={u.avatar_url}
                updatedAt={u.updated_at || u.created_at}
                title={`Zoom ${u.username || 'User'}'s photo`}
                onImageClick={(resolvedUrl) =>
                  setZoomImage({
                    url: resolvedUrl,
                    title: `${u.username || 'System Account'} — Profile Photo`,
                  })
                }
              />
            </div>
            <div className="flex flex-col">
              <div className="flex items-center gap-1.5">
                <span className="text-(--color-text) opacity-90">
                  {u.username || 'System Account'}
                </span>
                {isSelfUser && (
                  <span className="text-[8px] bg-(--color-primary) text-white rounded px-1.5 py-0.5 font-mono uppercase font-bold tracking-wider">
                    YOU
                  </span>
                )}
              </div>
            </div>
          </div>
        );
      },
    },
    {
      key: 'email',
      header: 'Email Address',
      sortable: true,
      render: (u) => {
        const isSelfUser = u.id === user?.id;
        const displayEmail = (isSelfUser ? user?.email : u.email) || '—';
        const isNoEmail = displayEmail.endsWith('@palomargym.noemail');

        return (
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs max-w-45 truncate block text-slate-400">
              {displayEmail}
            </span>
            {isNoEmail && (
              <span className="text-[9px] bg-amber-500/10 text-amber-500 border border-amber-500/20 px-1.5 py-0.5 rounded font-mono font-semibold">
                No-Email (Local)
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: 'role',
      header: 'Role',
      sortable: true,
      render: (u) => {
        const isSelfUser = u.id === user?.id;
        const displayEmail = (isSelfUser ? user?.email : u.email) || '—';

        if (isSuperAdminRow(displayEmail)) {
          return (
            <span className="text-[9px] font-heading tracking-widest px-2 py-1 rounded-full uppercase bg-amber-500/10 text-amber-500 border border-amber-500/20 font-bold">
              superadmin
            </span>
          );
        }

        const draft = drafts[u.id];
        const isModified =
          draft && draft.role !== undefined && draft.role !== u.role;
        const rawRole = u.role || 'staff';
        const effectiveBaseRole =
          rawRole.toLowerCase() === 'superadmin'
            ? 'admin'
            : rawRole;
        const currentRole = draft?.role || effectiveBaseRole;

        const getRoleBadge = (role: string) => {
          return (
            <span
              className={`text-[9px] font-heading tracking-widest px-2 py-1 rounded-full uppercase font-bold transition-all ${
                role === 'admin'
                  ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                  : 'bg-blue-500/10 text-blue-400 border border-blue-500/20'
              }`}
            >
              {role}
            </span>
          );
        };

        if (isSelfUser || isProtectedAdminAccount(u)) {
          return getRoleBadge(effectiveBaseRole);
        }

        return (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleToggleUserRole(u.id, effectiveBaseRole as any);
            }}
            title="Click to toggle account role draft"
            className="hover:opacity-85 cursor-pointer text-left transition-opacity"
          >
            {isModified ? (
              <div className="flex items-center gap-1.5">
                <span className="opacity-40 line-through scale-90 origin-left block">
                  {getRoleBadge(effectiveBaseRole)}
                </span>
                <span className="text-[10px] text-blue-500 font-bold">→</span>
                <span className=" block">
                  {getRoleBadge(currentRole)}
                </span>
              </div>
            ) : (
              getRoleBadge(currentRole)
            )}
          </button>
        );
      },
    },
    {
      key: 'status',
      header: 'Status & Presence',
      sortable: true,
      render: (u) => {
        const isSelfUser = u.id === user?.id;
        const compStatus = getComputedUserStatus(u);
        const draft = drafts[u.id];
        const isModified = draft && draft.status !== undefined;

        const getStatusBadge = (
          status: 'online' | 'offline' | 'pending' | 'disabled'
        ) => {
          if (status === 'disabled') {
            return (
              <span className="flex items-center gap-1.5 text-xs text-rose-500 font-semibold font-mono">
                <span className="w-2 h-2 bg-rose-500 rounded-full shrink-0" />
                <span>Disabled</span>
              </span>
            );
          } else if (status === 'pending') {
            return (
              <span className="flex items-center gap-1.5 text-xs text-amber-500 font-semibold font-mono">
                <span className="w-2 h-2 bg-amber-500 rounded-full shrink-0" />
                <span>Pending</span>
              </span>
            );
          } else if (status === 'online') {
            return (
              <span className="flex items-center gap-1.5 text-xs text-emerald-500 font-semibold font-mono">
                <span className="relative flex h-2 w-2 shrink-0">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
                </span>
                <span>Online</span>
              </span>
            );
          } else {
            return (
              <span className="flex items-center gap-1.5 text-xs text-slate-400 dark:text-slate-500 font-semibold font-mono">
                <span className="w-2 h-2 bg-slate-400 dark:bg-slate-500 rounded-full shrink-0" />
                <span>Offline</span>
              </span>
            );
          }
        };

        const isAccountDisabled = compStatus === 'disabled';

        return (
          <div className="flex items-center gap-2.5">
            <div className="min-w-[80px]">
              {getStatusBadge(compStatus)}
            </div>

            {!isSelfUser && !isProtectedAdminAccount(u) && !isSuperAdminAccount(u) && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleToggleUserStatus(
                    u.id,
                    compStatus,
                    u.role || 'staff'
                  );
                }}
                title={
                  isAccountDisabled
                    ? 'Account is Disabled. Click to enable access.'
                    : 'Account is Enabled. Click to disable (locks out login).'
                }
                className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                  isAccountDisabled
                    ? 'bg-slate-300 dark:bg-slate-700'
                    : 'bg-emerald-600'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition duration-200 ease-in-out ${
                    isAccountDisabled ? 'translate-x-0.5' : 'translate-x-4'
                  }`}
                />
              </button>
            )}

            {isModified && (
              <span className="text-[10px] text-blue-500 font-bold font-mono">
                (Draft)
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      headerClassName: 'text-right',
      cellClassName: 'text-right',
      render: (u) => {
        const isSelfUser = u.id === user?.id;
        if (isSelfUser) {
          return (
            <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono pr-2">
              Active Session
            </span>
          );
        }

        const isTargetSuperAdmin = isSuperAdminAccount(u);
        const isProtectedAdmin = isProtectedAdminAccount(u);
        const isNoEmailAccount =
          !u.email || u.email.endsWith('@palomargym.noemail');

        return (
          <div
            className="flex items-center justify-end gap-1.5"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Action 1: Edit Profile (Username & Profile Photo) */}
            {!isTargetSuperAdmin && !isProtectedAdmin && (
              <button
                type="button"
                onClick={() => handleOpenEditProfile(u)}
                title={`Edit profile picture & username for ${u.username}`}
                aria-label={`Edit profile for ${u.username}`}
                className="w-8 h-8 rounded-full border border-slate-200 dark:border-slate-800 bg-slate-100/90 dark:bg-slate-900/60 hover:bg-blue-500/10 hover:border-blue-500/30 text-slate-600 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 flex items-center justify-center transition-all cursor-pointer shadow-xs active:scale-95 shrink-0"
              >
                <Edit3 className="w-3.5 h-3.5" />
              </button>
            )}

            {/* Action 2: Send Reset Password (Requires Email) */}
            <button
              type="button"
              onClick={() => handleSendResetPassword(u)}
              disabled={isSendingReset === u.id || isNoEmailAccount}
              title={
                isNoEmailAccount
                  ? 'Local accounts have no external email'
                  : `Send password reset email to ${u.email}`
              }
              aria-label={`Send password reset to ${u.username}`}
              className={`w-8 h-8 rounded-full border flex items-center justify-center transition-all shadow-xs active:scale-95 shrink-0 ${
                isNoEmailAccount
                  ? 'border-slate-200 dark:border-slate-800/40 bg-slate-50 dark:bg-transparent text-slate-400 dark:text-slate-600 opacity-40 cursor-not-allowed'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-100/90 dark:bg-slate-900/60 hover:bg-emerald-500/10 hover:border-emerald-500/30 text-slate-600 dark:text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer disabled:opacity-50'
              }`}
            >
              {isSendingReset === u.id ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-500 dark:text-emerald-400" />
              ) : (
                <KeyRound className="w-3.5 h-3.5" />
              )}
            </button>

            {/* Action 3: Delete Account */}
            {isTargetSuperAdmin ? (
              <div
                title="Superadmin account protected"
                className="w-8 h-8 rounded-full border border-slate-200 dark:border-slate-800/40 bg-slate-50 dark:bg-transparent text-slate-400 dark:text-slate-600 opacity-40 flex items-center justify-center cursor-not-allowed shrink-0"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
              </div>
            ) : isProtectedAdmin ? (
              <div
                title="Admin accounts can only be deleted by the Superadmin"
                className="w-8 h-8 rounded-full border border-slate-200 dark:border-slate-800/40 bg-slate-50 dark:bg-transparent text-slate-400 dark:text-slate-600 opacity-40 flex items-center justify-center cursor-not-allowed shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => handleDeleteUserClick(u)}
                disabled={isDeletingUser === u.id}
                title={`Delete user account ${u.username}`}
                aria-label={`Delete user account ${u.username}`}
                className="w-8 h-8 rounded-full border border-slate-200 dark:border-slate-800 bg-slate-100/90 dark:bg-slate-900/60 hover:bg-rose-500/10 hover:border-rose-500/30 text-slate-600 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-500 flex items-center justify-center transition-all cursor-pointer shadow-xs active:scale-95 disabled:opacity-50 shrink-0"
              >
                {isDeletingUser === u.id ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-500" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
              </button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6 font-body text-(--color-text)">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-heading tracking-widest uppercase text-(--color-text)">
            User Management
          </h2>
          <p className="text-sm text-slate-400 mt-1 font-medium">
            Pre-register staff accounts and manage system user permissions.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap self-start sm:self-auto">
          <button
            onClick={() => setIsCreateModalOpen(true)}
            className="px-4 py-2.5 bg-(--color-primary) hover:opacity-90 text-white text-[10px] font-heading tracking-widest uppercase rounded-lg transition-all cursor-pointer shadow-xs active:scale-95"
          >
            + Pre-Register User
          </button>
        </div>
      </div>

      {/* Quick Filter Chips */}
      <div className="flex items-center gap-1.5 flex-wrap overflow-x-auto pb-1 text-xs">
        {(
          [
            { id: 'all', label: 'All Accounts', count: systemUsers.length },
            {
              id: 'admin',
              label: 'Admins',
              count: systemUsers.filter(
                (u) => (drafts[u.id]?.role || u.role) === 'admin'
              ).length,
            },
            {
              id: 'staff',
              label: 'Staff',
              count: systemUsers.filter(
                (u) => (drafts[u.id]?.role || u.role) === 'staff'
              ).length,
            },
            {
              id: 'online',
              label: 'Online',
              count: systemUsers.filter(
                (u) => getComputedUserStatus(u) === 'online'
              ).length,
            },
            {
              id: 'offline',
              label: 'Offline',
              count: systemUsers.filter(
                (u) => getComputedUserStatus(u) === 'offline'
              ).length,
            },
            {
              id: 'pending',
              label: 'Pending',
              count: systemUsers.filter(
                (u) => getComputedUserStatus(u) === 'pending'
              ).length,
            },
            {
              id: 'disabled',
              label: 'Disabled',
              count: systemUsers.filter(
                (u) => getComputedUserStatus(u) === 'disabled'
              ).length,
            },
          ] as const
        ).map((filter) => {
          const isActive = activeFilter === filter.id;
          return (
            <button
              key={filter.id}
              type="button"
              onClick={() => {
                triggerHapticButton();
                setActiveFilter(filter.id);
              }}
              className={`px-3 py-1.5 rounded-lg font-heading tracking-wider text-[10px] uppercase font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                isActive
                  ? 'bg-(--color-primary) text-white shadow-xs'
                  : 'bg-(--bg-card) border border-(--border-color) text-slate-400 hover:text-(--color-text)'
              }`}
            >
              <span>{filter.label}</span>
              <span
                className={`text-[9px] px-1.5 py-0.2 rounded-full font-mono ${
                  isActive
                    ? 'bg-white/20 text-white'
                    : 'bg-(--bg-input) text-slate-400'
                }`}
              >
                {filter.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Desktop Table View */}
      <div className="hidden sm:block p-1 rounded-2xl border border-(--border-color) bg-(--bg-card) overflow-x-auto lg:overflow-x-visible w-full">
        <Table<any>
          data={filteredUsers}
          columns={columns}
          searchKeys={['username', 'email', 'role', 'status']}
          searchPlaceholder="Search system users..."
          defaultSortKey="username"
          defaultSortDirection="asc"
          itemsPerPage={useResponsiveItemsPerPage()}
          loading={isLoadingUsers}
          loadingLabel="Retrieving system user profiles..."
          onRowClick={(u) => handleOpenUserDetail(u)}
        />
      </div>

      {/* Mobile Responsive Cards View */}
      <div className="block sm:hidden space-y-3">
        {/* Mobile Search Input */}
        <div className="relative w-full">
          <input
            type="text"
            autoComplete="off"
            spellCheck={false}
            autoCorrect="off"
            value={mobileSearch}
            onChange={(e) => setMobileSearch(e.target.value)}
            placeholder="Search accounts by name, email, or role..."
            className="w-full pl-9 pr-4 py-2 border border-(--border-color) rounded-xl bg-(--bg-card) text-xs text-(--color-text) placeholder:text-slate-400 outline-none focus:border-slate-400 transition-all font-medium"
          />
          <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        </div>

        {isLoadingUsers ? (
          <div className="p-8 text-center text-xs text-slate-400 font-mono flex items-center justify-center gap-2 bg-(--bg-card) rounded-2xl border border-(--border-color)">
            <Loader2 className="w-4 h-4 animate-spin text-rose-500" />
            <span>Retrieving system user profiles...</span>
          </div>
        ) : mobileDisplayUsers.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400 font-mono bg-(--bg-card) rounded-2xl border border-(--border-color)">
            No matching system accounts found.
          </div>
        ) : (
          mobileDisplayUsers.map((u) => {
            const isSelfUser = u.id === user?.id;
            const displayEmail = (isSelfUser ? user?.email : u.email) || '—';
            const isNoEmail = displayEmail.endsWith('@palomargym.noemail');
            const compStatus = getComputedUserStatus(u);
            const draft = drafts[u.id];
            const isStatusModified = draft && draft.status !== undefined;
            const isRoleModified =
              draft && draft.role !== undefined && draft.role !== u.role;
            const isAccountDisabled = compStatus === 'disabled';

            const rawRole = u.role || 'staff';
            const effectiveBaseRole =
              rawRole.toLowerCase() === 'superadmin' ? 'admin' : rawRole;
            const currentRole = draft?.role || effectiveBaseRole;
            const isTargetSuperAdmin =
              isSuperAdminAccount(u) || isSuperAdminRow(displayEmail);
            const isProtectedAdmin = isProtectedAdminAccount(u);

            return (
              <div
                key={u.id || u.username}
                onClick={() => handleOpenUserDetail(u)}
                className={`p-4 rounded-2xl border transition-all bg-(--bg-card) shadow-xs cursor-pointer hover:border-blue-500/40 ${
                  isAccountDisabled
                    ? 'border-red-500/25 dark:border-red-500/30'
                    : 'border-(--border-color)'
                }`}
              >
                {/* Header Row: Avatar, Username, Email, Role */}
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full overflow-hidden bg-(--bg-input) flex items-center justify-center text-xs border border-(--border-color) shrink-0">
                      <AvatarImage
                        src={u.avatar_url}
                        updatedAt={u.updated_at || u.created_at}
                        title={`Zoom ${u.username || 'User'}'s photo`}
                        onImageClick={(resolvedUrl) =>
                          setZoomImage({
                            url: resolvedUrl,
                            title: `${u.username || 'System Account'} — Profile Photo`,
                          })
                        }
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-sm text-(--color-text) truncate block">
                          {u.username || 'System Account'}
                        </span>
                        {isSelfUser && (
                          <span className="text-[8px] bg-(--color-primary) text-white rounded px-1.5 py-0.5 font-mono uppercase font-bold tracking-wider">
                            YOU
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <span className="font-mono text-[11px] truncate block text-slate-400 max-w-[170px]">
                          {displayEmail}
                        </span>
                        {isNoEmail && (
                          <span className="text-[8px] bg-amber-500/10 text-amber-500 border border-amber-500/20 px-1 py-0.2 rounded font-mono font-semibold shrink-0">
                            Local
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Role Badge / Draft Toggle */}
                  <div className="shrink-0">
                    {isTargetSuperAdmin ? (
                      <span className="text-[9px] font-heading tracking-widest px-2.5 py-1 rounded-full uppercase bg-amber-500/10 text-amber-500 border border-amber-500/20 font-bold">
                        SUPERADMIN
                      </span>
                    ) : isSelfUser || isProtectedAdmin ? (
                      <span
                        className={`text-[9px] font-heading tracking-widest px-2.5 py-1 rounded-full uppercase font-bold ${
                          effectiveBaseRole === 'admin'
                            ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                            : 'bg-blue-500/10 text-blue-400 border border-blue-500/20'
                        }`}
                      >
                        {effectiveBaseRole}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleUserRole(u.id, effectiveBaseRole as any);
                        }}
                        className="hover:opacity-85 cursor-pointer transition-opacity"
                        title="Click to toggle account role draft"
                      >
                        {isRoleModified ? (
                          <div className="flex items-center gap-1">
                            <span className="text-[9px] font-heading tracking-widest px-2 py-0.5 rounded-full uppercase opacity-40 line-through bg-slate-500/10 text-slate-400">
                              {effectiveBaseRole}
                            </span>
                            <span className="text-[10px] text-blue-500 font-bold">
                              →
                            </span>
                            <span
                              className={`text-[9px] font-heading tracking-widest px-2.5 py-1 rounded-full uppercase font-bold ${
                                currentRole === 'admin'
                                  ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                                  : 'bg-blue-500/10 text-blue-400 border border-blue-500/20'
                              }`}
                            >
                              {currentRole}
                            </span>
                          </div>
                        ) : (
                          <span
                            className={`text-[9px] font-heading tracking-widest px-2.5 py-1 rounded-full uppercase font-bold ${
                              currentRole === 'admin'
                                ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                                : 'bg-blue-500/10 text-blue-400 border border-blue-500/20'
                            }`}
                          >
                            {currentRole}
                          </span>
                        )}
                      </button>
                    )}
                  </div>
                </div>

                {/* Status & Presence Divider Row */}
                <div className="mt-3 pt-3 border-t border-(--border-color) flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-heading uppercase tracking-wider text-slate-400 font-bold">
                      Status:
                    </span>
                    {compStatus === 'disabled' && (
                      <span className="flex items-center gap-1.5 text-xs text-rose-500 font-semibold font-mono">
                        <span className="w-2 h-2 bg-rose-500 rounded-full shrink-0" />
                        <span>Disabled</span>
                      </span>
                    )}
                    {compStatus === 'pending' && (
                      <span className="flex items-center gap-1.5 text-xs text-amber-500 font-semibold font-mono">
                        <span className="w-2 h-2 bg-amber-500 rounded-full shrink-0" />
                        <span>Pending</span>
                      </span>
                    )}
                    {compStatus === 'online' && (
                      <span className="flex items-center gap-1.5 text-xs text-emerald-500 font-semibold font-mono">
                        <span className="relative flex h-2 w-2 shrink-0">
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                          <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
                        </span>
                        <span>Online</span>
                      </span>
                    )}
                    {compStatus === 'offline' && (
                      <span className="flex items-center gap-1.5 text-xs text-slate-400 dark:text-slate-500 font-semibold font-mono">
                        <span className="w-2 h-2 bg-slate-400 dark:bg-slate-500 rounded-full shrink-0" />
                        <span>Offline</span>
                      </span>
                    )}
                    {isStatusModified && (
                      <span className="text-[9px] text-blue-500 font-bold font-mono">
                        (Draft)
                      </span>
                    )}
                  </div>

                  {/* Toggle Switch */}
                  {!isSelfUser && !isProtectedAdmin && !isTargetSuperAdmin && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleUserStatus(
                          u.id,
                          compStatus,
                          u.role || 'staff'
                        );
                      }}
                      title={
                        isAccountDisabled
                          ? 'Account is Disabled. Click to enable access.'
                          : 'Account is Enabled. Click to disable (locks out login).'
                      }
                      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                        isAccountDisabled
                          ? 'bg-slate-300 dark:bg-slate-700'
                          : 'bg-emerald-600'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition duration-200 ease-in-out ${
                          isAccountDisabled ? 'translate-x-0.5' : 'translate-x-4'
                        }`}
                      />
                    </button>
                  )}
                </div>

                {/* Mobile Action Buttons Row */}
                <div
                  className="mt-3 pt-2.5 border-t border-(--border-color) flex items-center justify-between gap-2"
                  onClick={(e) => e.stopPropagation()}
                >
                  {isSelfUser ? (
                    <span className="text-[10px] text-slate-400 font-mono">
                      Active Session (Signed In)
                    </span>
                  ) : (
                    <div className="flex items-center justify-end gap-2 w-full">
                      {!isTargetSuperAdmin && !isProtectedAdmin && (
                        <button
                          type="button"
                          onClick={() => handleOpenEditProfile(u)}
                          className="flex-1 py-1.5 px-2 bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 text-slate-700 dark:text-slate-300 rounded-lg text-[10px] font-heading font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5 text-slate-400" />
                          <span>Edit</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleSendResetPassword(u)}
                        disabled={isSendingReset === u.id || isNoEmail}
                        className="flex-1 py-1.5 px-2 bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 text-slate-700 dark:text-slate-300 rounded-lg text-[10px] font-heading font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all disabled:opacity-40 cursor-pointer"
                      >
                        {isSendingReset === u.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-500" />
                        ) : (
                          <KeyRound className="w-3.5 h-3.5 text-amber-500" />
                        )}
                        <span>Reset</span>
                      </button>

                      {!isTargetSuperAdmin && !isProtectedAdmin && (
                        <button
                          type="button"
                          onClick={() => handleDeleteUserClick(u)}
                          disabled={isDeletingUser === u.id}
                          className="py-1.5 px-3 bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 rounded-lg text-[10px] font-heading font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all disabled:opacity-40 cursor-pointer"
                        >
                          {isDeletingUser === u.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                          <span>Delete</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Edit User Profile (Photo & Username) Modal */}
      <Modal
        isOpen={isEditProfileModalOpen}
        onClose={() => {
          setIsEditProfileModalOpen(false);
        }}
        title="Edit User Profile"
      >
        <form
          onSubmit={handleSaveProfileChanges}
          className="text-left w-full space-y-4 font-body"
        >
          {/* Avatar Photo Section */}
          <div className="flex flex-col items-center gap-3 p-4 rounded-2xl bg-(--bg-card) border border-(--border-color)">
            <div className="relative group w-20 h-20 rounded-full overflow-hidden border-2 border-(--border-color) bg-(--bg-input) flex items-center justify-center shadow-md">
              {avatarPreviewUrl ? (
                <img
                  src={avatarPreviewUrl}
                  alt="Avatar Preview"
                  title="Click to inspect photo"
                  onClick={() =>
                    setZoomImage({
                      url: avatarPreviewUrl,
                      title: `${editUsername || 'User'} — Profile Preview`,
                    })
                  }
                  className="w-full h-full object-cover cursor-zoom-in"
                />
              ) : editTargetUser?.avatar_url && !removeExistingAvatar ? (
                <AvatarImage
                  src={editTargetUser.avatar_url}
                  updatedAt={editTargetUser.updated_at || editTargetUser.created_at}
                  title="Click to inspect photo"
                  onImageClick={(resolvedUrl) =>
                    setZoomImage({
                      url: resolvedUrl,
                      title: `${editUsername || editTargetUser.username || 'User'} — Profile Photo`,
                    })
                  }
                />
              ) : (
                <div className="w-full h-full bg-slate-800 flex items-center justify-center text-xl font-bold text-white uppercase">
                  {editUsername ? (
                    editUsername.charAt(0)
                  ) : (
                    <User className="w-8 h-8 text-slate-400" />
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => editFileInputRef.current?.click()}
                className="px-3 py-1.5 rounded-lg border border-(--border-color) bg-(--bg-input) hover:opacity-90 text-[10px] font-heading uppercase tracking-wider text-(--color-text) cursor-pointer transition-all flex items-center gap-1.5"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>
                  {editAvatarFile ||
                  (editTargetUser?.avatar_url && !removeExistingAvatar)
                    ? 'Change Photo'
                    : 'Upload Photo'}
                </span>
              </button>

              {(editAvatarFile ||
                (editTargetUser?.avatar_url && !removeExistingAvatar)) && (
                <button
                  type="button"
                  onClick={() => {
                    setEditAvatarFile(null);
                    setAvatarPreviewUrl(null);
                    setRemoveExistingAvatar(true);
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-red-500/20 bg-red-500/10 text-red-500 hover:bg-red-500/20 text-[10px] font-heading uppercase tracking-wider cursor-pointer transition-all flex items-center gap-1"
                  title="Remove Photo"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Remove</span>
                </button>
              )}
            </div>

            <input
              ref={editFileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleAvatarFileSelect}
            />
          </div>

          {/* Username Section */}
          <div className="field-wrap">
            <input
              type="text"
              id="editTargetUsername"
              autoComplete="off"
              spellCheck={false}
              autoCorrect="off"
              placeholder=" "
              required
              value={editUsername}
              onChange={(e) => setEditUsername(e.target.value)}
              className="field-input text-xs"
            />
            <label htmlFor="editTargetUsername" className="field-label text-xs">
              Account Username
            </label>
          </div>

          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                if (editTargetUser?.id) {
                  useModalDraftStore
                    .getState()
                    .clearDraft(location.pathname, `user-edit:${editTargetUser.id}`);
                }
                setIsEditProfileModalOpen(false);
                setEditTargetUser(null);
                setEditAvatarFile(null);
                setAvatarPreviewUrl(null);
                setRemoveExistingAvatar(false);
              }}
              className="flex-1 px-4 py-2.5 bg-(--bg-input) text-(--color-text) text-[10px] font-heading tracking-wider uppercase rounded-xl hover:opacity-90 transition-all cursor-pointer text-center"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSavingUser || !editUsername.trim()}
              className="flex-1 px-4 py-2.5 bg-(--color-primary) text-white text-[10px] font-heading tracking-wider uppercase rounded-xl hover:opacity-90 transition-all cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {isSavingUser ? (
                <>
                  <Loader2 className="w-3 h-3 animate-spin" />
                  Saving...
                </>
              ) : (
                'Save Changes'
              )}
            </button>
          </div>
        </form>
      </Modal>

      {/* Confirmation Overlay Portals */}
      <Modal
        isOpen={isDeleteModalOpen}
        onClose={() => {
          setDeleteModalOpen(false);
          setDeleteTargetUser(null);
          setDeleteConfirmText('');
        }}
        title="Confirm User Deletion"
      >
        {deleteTargetUser && (
          <div className="space-y-4 font-body text-left">
            <p className="text-xs text-slate-400 leading-normal font-bold">
              Are you sure you want to permanently delete user{' '}
              <strong className="text-(--color-text) font-extrabold font-heading">
                "{deleteTargetUser.username}"
              </strong>
              ? This action cannot be undone.
            </p>

            {deleteTargetUser.status !== 'pending' ? (
              <div className="space-y-2">
                <label
                  htmlFor="deleteConfirmInput"
                  className="text-[10px] font-bold uppercase tracking-wider text-slate-400"
                >
                  To confirm, type the username{' '}
                  <span className="font-mono text-(--color-text) select-all font-extrabold">
                    {deleteTargetUser.username}
                  </span>{' '}
                  below:
                </label>
                <input
                  id="deleteConfirmInput"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  autoCorrect="off"
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  placeholder="Type username to verify"
                  className="w-full px-4 py-3 border border-(--border-color) rounded-xl text-xs bg-(--bg-page) text-(--color-text) outline-none focus:ring-1 focus:ring-red-500 transition-all font-semibold"
                />
              </div>
            ) : (
              <p className="text-[11px] text-amber-500 font-bold bg-amber-500/5 border border-amber-500/10 p-3 rounded-xl">
                * Note: Since this invitation status is pending, no input
                verification is required to discard it.
              </p>
            )}

            <div className="flex gap-3 pt-2">
              <Button
                variant="secondary"
                onClick={() => {
                  setDeleteModalOpen(false);
                  setDeleteTargetUser(null);
                  setDeleteConfirmText('');
                }}
              >
                Cancel
              </Button>
              <Button
                onClick={handleConfirmDelete}
                loading={isDeletingUser === deleteTargetUser.id}
                loadingLabel="DELETING..."
                disabled={
                  deleteTargetUser.status !== 'pending' &&
                  deleteConfirmText !== deleteTargetUser.username &&
                  deleteConfirmText !== deleteTargetUser.email
                }
                className="bg-red-600 hover:bg-red-700 text-white font-heading text-xs tracking-wider uppercase shadow-md cursor-pointer disabled:opacity-50"
              >
                Confirm Delete
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* ─── Pre-Register Modal (Dual Options: Email vs Non-Email / Local) ─── */}
      <Modal
        isOpen={isCreateModalOpen}
        onClose={() => {
          setIsCreateModalOpen(false);
        }}
        title="Pre-Register Account"
      >
        <form
          onSubmit={handleCreateUserSubmit}
          className="text-left w-full space-y-4 font-body"
        >
          {/* Account Mode Switcher Tabs */}
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-(--bg-input) rounded-xl border border-(--border-color)">
            <button
              type="button"
              onClick={() => setAccountType('email')}
              className={`py-2 px-3 text-[10px] font-heading uppercase tracking-wider rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                accountType === 'email'
                  ? 'bg-(--color-primary) text-white font-bold shadow-xs'
                  : 'text-slate-400 hover:text-(--color-text)'
              }`}
            >
              <Mail className="w-3.5 h-3.5" />
              <span>Email-Based</span>
            </button>
            <button
              type="button"
              onClick={() => setAccountType('noemail')}
              className={`py-2 px-3 text-[10px] font-heading uppercase tracking-wider rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                accountType === 'noemail'
                  ? 'bg-(--color-primary) text-white font-bold shadow-xs'
                  : 'text-slate-400 hover:text-(--color-text)'
              }`}
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>Username Only</span>
            </button>
          </div>

          {/* Mode Banner Description */}
          {accountType === 'email' ? (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-blue-500/10 border border-blue-500/20 text-xs text-blue-600 dark:text-blue-400 font-medium">
              <Mail className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Standard invitation. An automated verification and signup email
                will be sent to the recipient inbox.
              </span>
            </div>
          ) : (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-600 dark:text-amber-400 font-medium">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Local staff ID account. Generates an internal{' '}
                <code>@palomargym.noemail</code> identity with direct password
                login.
              </span>
            </div>
          )}

          {/* User Name Field */}
          <div className="field-wrap">
            <input
              type="text"
              id="newUserName"
              autoComplete="off"
              spellCheck={false}
              autoCorrect="off"
              placeholder=" "
              required
              value={newUserName}
              onChange={(e) => setNewUserName(e.target.value)}
              className="field-input text-xs"
            />
            <label htmlFor="newUserName" className="field-label text-xs">
              {accountType === 'email'
                ? 'Display Full Name'
                : 'Account Username / Staff ID'}
            </label>
          </div>

          {/* Email vs Password Switch */}
          {accountType === 'email' ? (
            <div className="field-wrap">
              <input
                type="email"
                id="newUserEmail"
                autoComplete="off"
                spellCheck={false}
                autoCorrect="off"
                placeholder=" "
                required
                value={newUserEmail}
                onChange={(e) => setNewUserEmail(e.target.value)}
                className="field-input text-xs"
              />
              <label htmlFor="newUserEmail" className="field-label text-xs">
                Email Address (Required)
              </label>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="relative field-wrap">
                <input
                  type={showPassword ? 'text' : 'password'}
                  id="newUserPassword"
                  autoComplete="off"
                  spellCheck={false}
                  autoCorrect="off"
                  placeholder=" "
                  required
                  value={newUserPassword}
                  onChange={(e) => setNewUserPassword(e.target.value)}
                  className="field-input text-xs pr-18"
                />
                <label
                  htmlFor="newUserPassword"
                  className="field-label text-xs"
                >
                  Initial Password (Min. 6 chars)
                </label>

                <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1 z-10">
                  <button
                    type="button"
                    onClick={generateRandomPassword}
                    title="Generate secure password"
                    className="w-7 h-7 aspect-square p-0 shrink-0 flex items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-white/10 text-slate-400 hover:text-blue-500 cursor-pointer transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    title={showPassword ? 'Hide password' : 'Show password'}
                    className="w-7 h-7 aspect-square p-0 shrink-0 flex items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-white/10 text-slate-400 hover:text-(--color-text) cursor-pointer transition-colors"
                  >
                    {showPassword ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>
              <p className="text-[10px] text-slate-400 font-mono">
                Assigned system identifier:{' '}
                <span className="text-(--color-text) font-semibold">
                  {newUserName.trim()
                    ? `${newUserName
                        .trim()
                        .toLowerCase()
                        .replace(/[^a-z0-9]/g, '')}@palomargym.noemail`
                    : 'username@palomargym.noemail'}
                </span>
              </p>
            </div>
          )}

          {/* Permission Role Selector */}
          <div className="grid gap-1.5">
            <label
              htmlFor="newUserRole"
              className="text-[10px] font-bold uppercase tracking-wider text-slate-400"
            >
              Assigned Permissions
            </label>
            <select
              id="newUserRole"
              value={newUserRole}
              onChange={(e) =>
                setNewUserRole(e.target.value as 'admin' | 'staff')
              }
              title="Select assigned permission role levels"
              aria-label="Select assigned permission role levels"
              className="w-full px-3 py-2.5 border border-(--border-color) rounded-xl text-xs bg-(--bg-page) text-(--color-text) uppercase font-bold tracking-wider outline-none focus:ring-1 focus:ring-(--color-primary) transition-all cursor-pointer"
            >
              <option value="staff">Staff Member</option>
              <option value="admin">Administrator</option>
            </select>
          </div>

          {/* Profile Photo (Optional) */}
          <div className="flex flex-col items-center gap-2 border border-dashed border-(--border-color) p-4 rounded-xl bg-(--bg-card)">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 text-center">
              Profile Photo (Optional)
            </span>
            <div className="flex items-center gap-3 w-full justify-center">
              <button
                type="button"
                onClick={() => modalFileInputRef.current?.click()}
                className="px-3 py-1.5 border border-(--border-color) bg-(--bg-input) rounded-lg hover:opacity-90 text-[10px] font-heading uppercase tracking-widest text-(--color-text) transition-colors cursor-pointer"
              >
                {newUserAvatar ? 'Change' : 'Select'}
              </button>
              {newUserAvatar && (
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-slate-400 max-w-30 truncate">
                    {newUserAvatar.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => setNewUserAvatar(null)}
                    title="Remove uploaded photo selection"
                    aria-label="Remove uploaded photo selection"
                    className="text-red-500 hover:text-red-700 p-1 rounded-md cursor-pointer flex items-center justify-center"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span className="sr-only">Remove photo</span>
                  </button>
                </div>
              )}
            </div>
            <input
              type="file"
              id="modal-avatar-upload"
              ref={modalFileInputRef}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  if (file.size > 8 * 1024 * 1024) {
                    toast.error('File exceeds the 8MB limit.');
                    return;
                  }
                  setNewUserAvatar(file);
                }
              }}
              className="hidden"
              accept="image/*"
              title="Upload optional profile picture"
              aria-label="Upload optional profile picture"
            />
          </div>

          {/* Action Buttons */}
          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                useModalDraftStore.getState().clearDraft(location.pathname, 'user-pre-register');
                setIsCreateModalOpen(false);
                setNewUserName('');
                setNewUserEmail('');
                setNewUserPassword('');
                setShowPassword(false);
                setNewUserRole('staff');
                setNewUserAvatar(null);
              }}
              className="flex-1 px-4 py-2.5 bg-(--bg-input) text-(--color-text) text-[10px] font-heading tracking-wider uppercase rounded-xl hover:opacity-90 transition-all cursor-pointer text-center"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={
                isCreatingUser ||
                !newUserName.trim() ||
                (accountType === 'email'
                  ? !newUserEmail.trim()
                  : !newUserPassword.trim())
              }
              className="flex-1 px-4 py-2.5 bg-(--color-primary) text-white text-[10px] font-heading tracking-wider uppercase rounded-xl hover:opacity-90 transition-all cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {isCreatingUser ? (
                <>
                  <Loader2 className="w-3 h-3 animate-spin" />
                  Registering...
                </>
              ) : (
                'Register'
              )}
            </button>
          </div>
        </form>
      </Modal>

      {/* Account Created / Credentials Handover Modal */}
      <Modal
        isOpen={Boolean(createdAccount)}
        onClose={() => setCreatedAccount(null)}
        title="Account Created Successfully"
      >
        {createdAccount && (
          <div className="space-y-4 font-body text-left">
            <p className="text-xs text-slate-400">
              The user has been registered in the system. You can copy the credentials below to provide them to the staff member.
            </p>

            <div className="p-3.5 rounded-xl bg-(--bg-input) border border-(--border-color) space-y-2 font-mono text-xs">
              <div className="flex justify-between items-center py-1 border-b border-(--border-color)/50">
                <span className="text-slate-400 text-[11px]">Staff Name:</span>
                <span className="font-bold text-(--color-text)">{createdAccount.name}</span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-(--border-color)/50">
                <span className="text-slate-400 text-[11px]">Login Identifier:</span>
                <span className="font-bold text-blue-500 break-all">{createdAccount.loginId}</span>
              </div>
              {createdAccount.password && (
                <div className="flex justify-between items-center py-1 border-b border-(--border-color)/50">
                  <span className="text-slate-400 text-[11px]">Initial Password:</span>
                  <span className="font-bold text-amber-500 tracking-wider">{createdAccount.password}</span>
                </div>
              )}
              <div className="flex justify-between items-center py-1">
                <span className="text-slate-400 text-[11px]">Assigned Role:</span>
                <span className="font-bold uppercase text-[10px] px-2 py-0.5 rounded-md bg-blue-500/10 text-blue-400 border border-blue-500/20">
                  {createdAccount.role}
                </span>
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={handleCopyCredentials}
                className="flex-1 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-heading tracking-wider uppercase rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 font-bold"
              >
                {hasCopiedCredentials ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Credentials</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setCreatedAccount(null)}
                className="px-5 py-2.5 bg-(--bg-input) text-(--color-text) text-[10px] font-heading tracking-wider uppercase rounded-xl hover:opacity-90 transition-all cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Full User Profile Details & Personal Audit Logs Modal */}
      <Modal
        isOpen={Boolean(selectedUserDetail)}
        onClose={() => setSelectedUserDetail(null)}
        title="Staff Profile & Committed Audit Log"
        className="max-w-2xl w-full text-left p-6 sm:p-8"
      >
        {selectedUserDetail && (() => {
          const u = selectedUserDetail;
          const isSelfUser = u.id === user?.id;
          const displayEmail = (isSelfUser ? user?.email : u.email) || '—';
          const isNoEmail = displayEmail.endsWith('@palomargym.noemail');
          const compStatus = getComputedUserStatus(u);
          const effectiveRole =
            drafts[u.id]?.role ||
            (String(u.role || 'staff').toLowerCase() === 'superadmin'
              ? 'admin'
              : u.role || 'staff');
          const isTargetSuperAdmin =
            isSuperAdminAccount(u) || isSuperAdminRow(displayEmail);
          const isProtectedAdmin = isProtectedAdminAccount(u);

          const filteredUserLogs = userAuditLogs.filter((log) => {
            if (!userAuditSearch.trim()) return true;
            const q = userAuditSearch.trim().toLowerCase();
            return (
              String(log.action || '').toLowerCase().includes(q) ||
              String(log.details || '').toLowerCase().includes(q)
            );
          });

          const createdLabel = u.created_at
            ? new Date(u.created_at).toLocaleString('en-US', {
                timeZone: 'Asia/Manila',
                month: 'short',
                day: 'numeric',
                year: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
              })
            : 'Unavailable';

          return (
            <div className="space-y-4 font-body text-left">
              {/* Top Profile Header Card */}
              <div className="p-4 rounded-2xl bg-(--bg-page) border border-(--border-color) flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-16 h-16 rounded-2xl overflow-hidden bg-(--bg-input) border border-(--border-color) flex items-center justify-center shrink-0 shadow-xs">
                    <AvatarImage
                      src={u.avatar_url}
                      updatedAt={u.updated_at || u.created_at}
                      title="Click to inspect & zoom profile image"
                      onImageClick={(resolvedUrl) =>
                        setZoomImage({
                          url: resolvedUrl,
                          title: `${u.username || 'Staff'} — Profile Photo`,
                        })
                      }
                      fallbackIcon={
                        <User className="w-7 h-7 text-slate-400" />
                      }
                    />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="text-base font-heading font-black uppercase tracking-wide text-(--color-text) truncate">
                        {u.username || 'System Account'}
                      </h4>
                      {isSelfUser && (
                        <span className="text-[9px] bg-(--color-primary) text-white rounded px-1.5 py-0.5 font-mono uppercase font-bold">
                          YOU
                        </span>
                      )}
                      <span
                        className={`text-[9px] font-heading tracking-widest px-2 py-0.5 rounded-full uppercase font-bold ${
                          isTargetSuperAdmin
                            ? 'bg-amber-500/10 text-amber-500 border border-amber-500/20'
                            : effectiveRole === 'admin'
                              ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                              : 'bg-blue-500/10 text-blue-400 border border-blue-500/20'
                        }`}
                      >
                        {isTargetSuperAdmin ? 'superadmin' : effectiveRole}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap text-xs">
                      {compStatus === 'online' && (
                        <span className="inline-flex items-center gap-1.5 text-emerald-500 font-semibold font-mono">
                          <span className="relative flex h-2 w-2 shrink-0">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
                          </span>
                          <span>Online Now</span>
                        </span>
                      )}
                      {compStatus === 'offline' && (
                        <span className="inline-flex items-center gap-1.5 text-slate-400 font-semibold font-mono">
                          <span className="w-2 h-2 bg-slate-400 rounded-full shrink-0" />
                          <span>Offline</span>
                        </span>
                      )}
                      {compStatus === 'pending' && (
                        <span className="inline-flex items-center gap-1.5 text-amber-500 font-semibold font-mono">
                          <span className="w-2 h-2 bg-amber-500 rounded-full shrink-0" />
                          <span>Pending Activation</span>
                        </span>
                      )}
                      {compStatus === 'disabled' && (
                        <span className="inline-flex items-center gap-1.5 text-rose-500 font-semibold font-mono">
                          <span className="w-2 h-2 bg-rose-500 rounded-full shrink-0" />
                          <span>Disabled</span>
                        </span>
                      )}
                      {u.avatar_url && (
                        <span className="text-[10px] text-blue-400 font-mono">
                          • Click photo to zoom
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {!isSelfUser && !isTargetSuperAdmin && !isProtectedAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedUserDetail(null);
                      handleOpenEditProfile(u);
                    }}
                    className="px-3 py-2 rounded-xl border border-(--border-color) bg-(--bg-card) hover:border-blue-500/40 text-xs font-heading font-bold uppercase tracking-wider text-(--color-text) flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition-all"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-blue-500" />
                    <span>Edit Profile</span>
                  </button>
                )}
              </div>

              {/* Account Metadata Details Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <div className="p-3 rounded-xl bg-(--bg-page) border border-(--border-color) space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <Mail className="w-3 h-3" />
                    Login Identifier / Email
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-(--color-text) font-semibold truncate">
                      {displayEmail}
                    </span>
                    {isNoEmail && (
                      <span className="text-[9px] bg-amber-500/10 text-amber-500 border border-amber-500/20 px-1.5 py-0.2 rounded font-mono shrink-0">
                        Local
                      </span>
                    )}
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-(--bg-page) border border-(--border-color) space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <Calendar className="w-3 h-3" />
                    Registered / Created
                  </span>
                  <div className="font-mono text-(--color-text) font-semibold">
                    {createdLabel}
                  </div>
                </div>

                <div className="sm:col-span-2 p-2.5 rounded-xl bg-(--bg-page) border border-(--border-color) flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    User Account ID
                  </span>
                  <span className="font-mono text-[11px] text-slate-400 select-all truncate">
                    {u.id || 'Unavailable'}
                  </span>
                </div>
              </div>

              {/* Committed User Audit Logs */}
              <div className="space-y-2.5 pt-1">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <History className="w-4 h-4 text-blue-500" />
                    <h5 className="text-xs font-heading font-black uppercase tracking-wider text-(--color-text)">
                      Committed Audit Log ({filteredUserLogs.length})
                    </h5>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <div className="relative flex-1 sm:w-48">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={userAuditSearch}
                        onChange={(e) => setUserAuditSearch(e.target.value)}
                        placeholder="Filter actions..."
                        className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-(--border-color) bg-(--bg-page) text-[11px] text-(--color-text) outline-none focus:border-blue-500"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => fetchUserAuditLogs(u)}
                      disabled={isLoadingUserLogs}
                      title="Refresh user audit logs"
                      className="w-8 h-8 flex items-center justify-center rounded-full border border-(--border-color) bg-(--bg-page) text-slate-400 hover:text-(--color-text) cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${isLoadingUserLogs ? 'animate-spin' : ''}`}
                      />
                    </button>
                  </div>
                </div>

                <div className="max-h-64 overflow-y-auto rounded-xl border border-(--border-color) bg-(--bg-page) divide-y divide-(--border-color)">
                  {isLoadingUserLogs ? (
                    <div className="p-6 flex items-center justify-center gap-2 text-xs text-slate-400 font-mono">
                      <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
                      <span>Loading committed actions...</span>
                    </div>
                  ) : filteredUserLogs.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-400 font-mono">
                      No audit log entries recorded for this user yet.
                    </div>
                  ) : (
                    filteredUserLogs.map((log) => (
                      <div key={log.id} className="p-3 space-y-1 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="px-2 py-0.5 rounded-md bg-blue-500/10 text-blue-500 border border-blue-500/20 font-mono font-bold text-[10px]">
                            {String(log.action || 'SYSTEM_ACTION')}
                          </span>
                          <span className="text-[10px] font-mono text-slate-400 whitespace-nowrap">
                            {log.created_at
                              ? new Date(log.created_at).toLocaleString('en-US', {
                                  timeZone: 'Asia/Manila',
                                  month: 'short',
                                  day: 'numeric',
                                  hour: 'numeric',
                                  minute: '2-digit',
                                })
                              : ''}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed font-medium">
                          {log.details || 'No details recorded.'}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="pt-1 flex justify-end">
                <button
                  type="button"
                  onClick={() => setSelectedUserDetail(null)}
                  className="px-5 py-2 rounded-xl bg-(--bg-input) text-(--color-text) text-[10px] font-heading tracking-wider uppercase hover:opacity-90 transition-all cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      <ImageZoomModal
        isOpen={Boolean(zoomImage)}
        onClose={() => setZoomImage(null)}
        imageUrl={zoomImage?.url || ''}
        title={zoomImage?.title || 'Profile Photo'}
      />
    </div>
  );
};
