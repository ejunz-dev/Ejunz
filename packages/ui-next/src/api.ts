// Components
export { Button } from './components/button';
export { Checkbox } from './components/checkbox';
export { Combobox } from './components/combobox';
export { ContextMenu } from './components/context-menu';
export { Dialog } from './components/dialog';
export { Glass } from './components/glass';
export { Input } from './components/input';
export { Menu } from './components/menu';
export { Modal, ModalAction, ModalBody, ModalClose, ModalFooter, ModalHeader, ModalTitle } from './components/modal';
export { Progress } from './components/progress';
export { RadioGroup } from './components/radio-group';
export { ScrollArea } from './components/scroll-area';
export { SearchField } from './components/search-field';
export { SegmentedControl } from './components/segmented-control';
export { Select } from './components/select';
export { Sheet } from './components/sheet';
export {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel,
  SidebarHeader, SidebarInset, SidebarGroupAction, SidebarMenu, SidebarMenuAction, SidebarMenuBadge,
  SidebarMenuButton, SidebarMenuItem, SidebarMenuSub, SidebarMenuSubButton, SidebarMenuSubItem,
  SidebarProvider, SidebarTrigger, useSidebar,
} from './components/sidebar';
export { Slider } from './components/slider';
export { Spinner } from './components/spinner';
export { Stepper } from './components/stepper';
export { Switch } from './components/switch';
export { TabBar } from './components/tab-bar';
export { Toolbar, ToolbarTitle } from './components/toolbar';
export { Tooltip } from './components/tooltip';
export { AgentPortraitIcon, BackIcon, ForwardIcon, GridIcon, MetaIcon, SessionBubbleIcon, TeamPeopleIcon, type IconSource } from './components/icons';
export { SYMBOL_NAMES, Symbol, type SymbolName, type SymbolProps } from './components/symbol';
export { AutoComplete, type AutoCompleteItem, type AutoCompleteProps } from './components/autocomplete';
export { Notification, NotificationHost, NotificationProvider } from './components/notification';
export { TopBar, type TopBarProps } from './components/TopBar';
export { Dock, type DockProps } from './components/Dock';
export { MarkdownEditor } from './components/markdown-editor';
export { ConversationRoot, DetailsPanel, ChatView, TrajectoryView, SessionActivityRow, StateDot, eventsToMessages, latestHistoryError, activityFromEvent, latestActivityPreview, mergeActivityPreview, userActivityPreview } from './components/session-history';
export type { ChatMessage, AgentAddonView, HistoryEntry, SessionEvent, SessionActivityPreview, SessionActivityKind, SessionSendStatus, StateDotState } from './components/session-history';
export { i18n } from './service/i18n';
export { WallpaperSetting } from './components/wallpaper/WallpaperSetting';
export { DockSettings } from './components/Dock/DockSettings';
export { KeyboardHelp } from './components/KeyboardHelp';
export { saveFooter, useFooterChanged } from './components/Dock/footer';
export { saveDesktop, useDesktopChanged } from './components/wallpaper/wallpaper';
export { useContainerNavigate as useDeskNavigate } from './containers/session';
export {
  UploadProgressDialog, useUploadFiles, compressImage, defaultUploadFilename, isUploadableImage, uploadFiles,
  type UploadDialogState, type UploadProgressDialogProps, type UploadedFile, type UploadOptions, type UploadPhase,
  type UploadProgress, type UseUploadFilesOptions, type UseUploadFilesResult,
} from './components/upload';

// Context
export { PageDataProvider, type PageData, usePageData, useUiContext, useUserContext } from './context/page-data';
export { loadPage } from './desktop/load-page';
export { type RefreshOptions, type RouterState, useNavigate, useRefresh, useRouterState } from './context/router';
export { useBuildUrl } from './hooks/use-build-url';

// Registry
export type {
  Interceptor, InterceptorEntry, InterceptorOptions,
  PluginAPI, PluginDefinition, RegisterPageOptions, RegisterContainerOptions,
  ContainerEntry, ContainerFamily, ContainerItemRegistration, ContainerPageEntry, ContainerPageRegistration,
  ContainerLoader, ContainerSlotName, SlotName,
} from './registry';
export { defineSlot, registerLayout, registerPage, registerContainer } from './registry';
export { pageComponent } from './registry/page';
export { default as desktopPagePreview } from './pages/desktop';
export { containerEntry, containerForPage, containerPages, containerSectionForPage } from './registry/container';
export type { ContainerContext } from './registry/container';

// Shared dependencies
export { default as React, useEffect, useMemo, useState } from 'react';
export { default as ReactDOM } from 'react-dom/client';
export { default as ReactDOMCore } from 'react-dom';
export { default as jsxRuntime } from 'react/jsx-runtime';
