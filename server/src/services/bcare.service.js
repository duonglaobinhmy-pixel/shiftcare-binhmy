// Integration boundary. BCare Legacy remains the only active provider.
// A future BCare New adapter must conform to these methods before activation.
export {loginBcare,bcareMe,getResidents,diagnostics,clearBcareTokenCache} from './bcare-legacy.service.js';
