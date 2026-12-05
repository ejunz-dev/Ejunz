// Components
export { Link, type LinkProps } from './components/link';
export { Card, type CardProps } from './components/card';
export { List, ListItem, type ListItemProps, type ListProps } from './components/list';
export { Button, type ButtonProps, type ButtonVariant } from './components/button';
export { Tag, type TagProps } from './components/tag';
export { Callout, type CalloutProps, type CalloutType } from './components/callout';
export { Field, type FieldProps } from './components/field';
export { AutoComplete, type AutoCompleteItem, type AutoCompleteProps } from './components/autocomplete';
export { Notification } from './components/notification';
export { Navigation } from './components/navigation';
export { DisclosureRow } from './pages/agent/components/primitives/DisclosureRow';
export { StateDot, type StateDotState } from './pages/agent/components/primitives/StateDot';
export { MarkdownText } from './pages/agent/components/primitives/markdown/MarkdownText';
export { SessionDrawer } from './pages/agent/components/structure/SessionDrawer';
export { AgentSettingsPanel } from './pages/agent/components/structure/AgentSettingsPanel';
export { ActionDialog } from './pages/agent/components/primitives/ActionDialog';
export { default as ActionDialogStyles } from './pages/agent/components/primitives/ActionDialog.module.css';
export { ConversationRoot } from './pages/agent/components/conversation/skeleton/ConversationRoot';
export { InputBar } from './pages/agent/components/conversation/skeleton/InputBar';
export { DetailsPanel } from './pages/agent/components/conversation/skeleton/DetailsPanel';
export { ChatView } from './pages/agent/components/conversation/chat/ChatView';
export { TrajectoryView } from './pages/agent/components/conversation/trajectory/TrajectoryView';
export { ApprovalPanel } from './pages/agent/components/interaction/ApprovalPanel';
export { SettingsRoot } from './pages/agent/components/settings/SettingsRoot';
export { ModelsSection } from './pages/agent/components/settings/ModelsSection';
export { eventsToMessages, latestHistoryError } from './pages/agent/runtime/conversation';
export { ToolViewCard } from './pages/agent/components/tool/toolviews/ToolViewCard';
export { i18n } from './i18n';
export { CatalogPreview } from './catalog-preview';
export { Footer } from './components/footer';
export { DesktopSettings } from './desktop/DesktopSettings';
export { default as DesktopPage } from './pages/desktop';
export { McpRequestsWidget, McpSessionsWidget } from './components/desktop';
export { FooterSettings } from './desktop/FooterSettings';
export { KeyboardHelp } from './desktop/KeyboardHelp';
export { saveFooter, useFooterChanged } from './desktop/footer';
export { saveDesktop, useDesktopChanged } from './desktop/wallpaper';
export { useContainerNavigate as useDeskNavigate } from './containers/session';
export * from './components/base-detail';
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
export { containerEntry, containerForPage, containerPages, containerSectionForPage } from './registry/container';
export type { ContainerContext } from './registry/container';

// Shared dependencies
export { default as React, useEffect, useMemo, useState } from 'react';
export { default as ReactDOM } from 'react-dom/client';
export { default as ReactDOMCore } from 'react-dom';
export { default as jsxRuntime } from 'react/jsx-runtime';
