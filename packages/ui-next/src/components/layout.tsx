import { defineSlot, registerLayout } from '../registry';
import { DesktopLayout, PlainLayout } from '../desktop/DesktopLayout';

registerLayout('plain', PlainLayout);

const Layout = defineSlot('layout:default', DesktopLayout);

export default Layout;
