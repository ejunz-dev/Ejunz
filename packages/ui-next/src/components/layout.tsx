import { registerLayout } from '../registry';
import { DesktopLayout, PlainLayout } from '../desktop/layout';
import { IpadLayout, SkyLayout, SonomaLayout, VenturaLayout } from '../desktop/backdrop-layouts';

registerLayout('plain', PlainLayout);
registerLayout('desktop', DesktopLayout);
registerLayout('ventura', VenturaLayout);
registerLayout('sonoma', SonomaLayout);
registerLayout('ipad', IpadLayout);
registerLayout('sky', SkyLayout);

export default DesktopLayout;
