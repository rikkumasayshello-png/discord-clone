import React from 'react';
import { useStore } from '../store/useStore';
import { CreateServerModal, ChannelModal, InviteModal, DeleteServerModal } from './ServerModals';
import { ProfileModal } from './ProfileModal';
import { UserSettingsModal } from './UserSettingsModal';
import { ServerSettingsModal } from './ServerSettingsModal';
import {
  SearchModal,
  QuickSwitcher,
  IncomingCallModal,
  ForwardModal,
  GenericConfirmModal,
  SetStatusModal,
  NotificationSettingsModal,
  BoostModal,
  NitroModal,
  ShopModal,
  EditServerProfileModal,
  CreateGroupDMModal,
  AddToGroupDMModal,
} from './MiscModals';
import { LeaveGuildConfirm } from '../components/ServerRail';
import { OwnerConsole } from './OwnerConsole';
import { ShortcutsModal, InboxModal, PinsModal } from './ExtraModals';

export function ModalHost() {
  const modal = useStore((s) => s.modal);
  const close = useStore((s) => s.closeModal);
  if (!modal) return null;
  const d = modal.data || {};
  switch (modal.type) {
    case 'create-server':
      return <CreateServerModal onClose={close} />;
    case 'discover':
      return <CreateServerModal onClose={close} />;
    case 'create-channel':
      return <ChannelModal data={{ mode: 'create', guildId: d.guildId, type: d.type, parentId: d.parentId }} onClose={close} />;
    case 'edit-channel':
      return <ChannelModal data={{ mode: 'edit', guildId: d.guildId, channelId: d.channelId }} onClose={close} />;
    case 'invite':
      return <InviteModal data={{ guildId: d.guildId, channelId: d.channelId }} onClose={close} />;
    case 'delete-server':
      return <DeleteServerModal data={{ guildId: d.guildId }} onClose={close} />;
    case 'confirm-leave':
      return <LeaveGuildConfirm guildId={d.guildId} onClose={close} />;
    case 'confirm':
      return <GenericConfirmModal data={d} onClose={close} />;
    case 'profile':
      return <ProfileModal data={d} onClose={close} />;
    case 'user-settings':
      return <UserSettingsModal onClose={close} />;
    case 'server-settings':
      return <ServerSettingsModal data={{ guildId: d.guildId, tab: d.tab }} onClose={close} />;
    case 'search':
      return <SearchModal data={{ guildId: d.guildId, channelId: d.channelId }} onClose={close} />;
    case 'quick-switcher':
      return <QuickSwitcher onClose={close} />;
    case 'incoming-call':
      return <IncomingCallModal data={d} onClose={close} />;
    case 'forward':
      return <ForwardModal data={d} onClose={close} />;
    case 'set-status':
      return <SetStatusModal onClose={close} />;
    case 'notification-settings':
      return <NotificationSettingsModal data={d} onClose={close} />;
    case 'boost':
      return <BoostModal data={{ guildId: d.guildId }} onClose={close} />;
    case 'nitro':
      return <NitroModal onClose={close} />;
    case 'shop':
      return <ShopModal onClose={close} />;
    case 'edit-server-profile':
      return <EditServerProfileModal data={{ guildId: d.guildId }} onClose={close} />;
    case 'create-group-dm':
      return <CreateGroupDMModal onClose={close} />;
    case 'add-to-group-dm':
      return <AddToGroupDMModal data={{ channelId: d.channelId }} onClose={close} />;
    case 'owner-console':
      return <OwnerConsole data={d} onClose={close} />;
    case 'shortcuts':
      return <ShortcutsModal onClose={close} />;
    case 'inbox':
      return <InboxModal onClose={close} />;
    case 'pins':
      return <PinsModal onClose={close} />;
    default:
      return null;
  }
}
