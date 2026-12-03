import { registerWindow } from '../registry/window';
import './settings';

registerWindow('sudo', { routes: ['user_sudo', 'sudo_auth'] });
