import { MetaIcon } from './icons';
import type { IconSource } from './icons';

export type { IconSource } from './icons';

export interface IconProps {
  icon?: IconSource;
  title: string;
  size?: number;
  className?: string;
  fill?: boolean;
}

/** Renders an app-provided image or text mark with a title fallback. */
export function Icon({ icon, title, size = 18, className, fill = true }: IconProps) {
  return <MetaIcon icon={icon} title={title} size={size} className={className} fill={fill} />;
}
