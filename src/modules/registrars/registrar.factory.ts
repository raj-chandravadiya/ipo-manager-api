import { AppError } from '../../common/errors/app-error.js';
import { BigshareProvider } from './providers/bigshare.provider.js';
import { IntegratedProvider } from './providers/integrated.provider.js';
import { KFintechProvider } from './providers/kfintech.provider.js';
import { MasProvider } from './providers/mas.provider.js';
import { MufgProvider } from './providers/mufg.provider.js';
import { PurvaProvider } from './providers/purva.provider.js';
import type { IRegistrarProvider } from './registrar.interface.js';
import type { RegistrarType } from './registrar.types.js';

const kfintechInstance = new KFintechProvider();
const mufgInstance = new MufgProvider();
const bigshareInstance = new BigshareProvider();
const masInstance = new MasProvider();
const purvaInstance = new PurvaProvider();
const integratedInstance = new IntegratedProvider();

export const RegistrarFactory = {
  /**
   * Identifies the registrar provider type from registrar name or allotment URL.
   */
  identifyRegistrar(nameOrUrl?: string | null): RegistrarType {
    if (!nameOrUrl) return 'OTHER';

    const text = nameOrUrl.toLowerCase();

    if (
      text.includes('kfin') ||
      text.includes('kfintech') ||
      text.includes('karvy') ||
      text.includes('ipostatus.kfintech')
    ) {
      return 'KFINTECH';
    }

    if (
      text.includes('link intime') ||
      text.includes('linkintime') ||
      text.includes('mufg') ||
      text.includes('mpms.mufg')
    ) {
      return 'MUFG';
    }

    if (text.includes('bigshare') || text.includes('bigshareonline')) {
      return 'BIGSHARE';
    }

    if (text.includes('mas serv') || text.includes('masserv') || /\bmas\b/.test(text)) {
      return 'MAS';
    }

    if (text.includes('purva') || text.includes('purvashare')) {
      return 'PURVA';
    }

    if (
      text.includes('integratedregistry') ||
      text.includes('integratedindia') ||
      text.includes('irms_v2') ||
      text.includes('integrated')
    ) {
      return 'INTEGRATED';
    }

    return 'OTHER';
  },

  /**
   * Returns the appropriate registrar provider instance.
   */
  getProvider(nameOrUrl?: string | null): IRegistrarProvider {
    const type = RegistrarFactory.identifyRegistrar(nameOrUrl);

    switch (type) {
      case 'KFINTECH':
        return kfintechInstance;
      case 'MUFG':
        return mufgInstance;
      case 'BIGSHARE':
        return bigshareInstance;
      case 'MAS':
        return masInstance;
      case 'PURVA':
        return purvaInstance;
      case 'INTEGRATED':
        return integratedInstance;
      default:
        throw AppError.badRequest(
          `Automated allotment checking is not supported yet for registrar: "${nameOrUrl || 'Unknown'}". Supported registrars: KFintech, MUFG / Link Intime, Bigshare Services, Mas Services, Purva Sharegistry, and Integrated Registry.`,
          'UNSUPPORTED_REGISTRAR',
        );
    }
  },
};
