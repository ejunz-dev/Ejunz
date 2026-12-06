import { registerLayout } from '../registry';
import { DesktopLayout, PlainLayout } from '../desktop/layout';

registerLayout('plain', PlainLayout);
registerLayout('desktop', DesktopLayout);

export default DesktopLayout;
