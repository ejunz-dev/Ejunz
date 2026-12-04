import { registerLayout } from '../registry';
import { DesktopLayout, PlainLayout } from '../desktop/DesktopLayout';

registerLayout('plain', PlainLayout);
registerLayout('desktop', DesktopLayout);

export default DesktopLayout;
