import type { PropsWithChildren } from 'react';
import { useDocumentTheme } from '../service/theme/useDocumentTheme';
import ipad from './backdrops/ipad.webp';
import sky from './backdrops/sky.webp';
import sonoma from './backdrops/sonoma.webp';
import ventura from './backdrops/ventura.webp';
import './backdrop-layouts.css';

function BackdropLayout({ children, image }: PropsWithChildren<{ image: string }>) {
  const theme = useDocumentTheme();
  return (
    <div className={`uix-backdrop-layout theme--${theme}`}>
      <img className="uix-backdrop-layout__image" src={image} alt="" aria-hidden="true" />
      <div className="uix-backdrop-layout__content">{children}</div>
    </div>
  );
}

export function VenturaLayout({ children }: PropsWithChildren) {
  return <BackdropLayout image={ventura}>{children}</BackdropLayout>;
}

export function SonomaLayout({ children }: PropsWithChildren) {
  return <BackdropLayout image={sonoma}>{children}</BackdropLayout>;
}

export function IpadLayout({ children }: PropsWithChildren) {
  return <BackdropLayout image={ipad}>{children}</BackdropLayout>;
}

export function SkyLayout({ children }: PropsWithChildren) {
  return <BackdropLayout image={sky}>{children}</BackdropLayout>;
}
