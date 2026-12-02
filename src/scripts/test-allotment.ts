import { Op } from 'sequelize';
import { sequelize } from '../config/database.js';
import { allotmentService } from '../modules/allotment/allotment.service.js';
import { Ipo } from '../modules/ipos/ipo.model.js';
import { LookupDetail } from '../modules/lookups/lookup-detail.model.js';
import { BigshareProvider } from '../modules/registrars/providers/bigshare.provider.js';
import { KFintechProvider } from '../modules/registrars/providers/kfintech.provider.js';
import { MufgProvider } from '../modules/registrars/providers/mufg.provider.js';
import { RegistrarFactory } from '../modules/registrars/registrar.factory.js';

interface ParsedArgs {
  ipoName: string;
  pan: string;
  force: boolean;
  registrar?: string;
}

function parseCliArgs(argv: string[]): ParsedArgs {
  let ipoName = '';
  let pan = '';
  let force = false;
  let registrar: string | undefined;
  const positional: string[] = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? '';
    const nextVal = argv[i + 1];
    if (arg === '--ipo' && nextVal !== undefined) {
      ipoName = nextVal;
      i++;
    } else if (arg === '--pan' && nextVal !== undefined) {
      pan = nextVal;
      i++;
    } else if (arg === '--registrar' && nextVal !== undefined) {
      registrar = nextVal;
      i++;
    } else if (arg === '--force' || arg === '-f') {
      force = true;
    } else if (arg && !arg.startsWith('-')) {
      positional.push(arg);
    }
  }

  if (!ipoName && positional[0]) {
    ipoName = positional[0];
  }
  if (!pan && positional[1]) {
    pan = positional[1];
  }

  return {
    ipoName: ipoName.trim(),
    pan: pan.trim().toUpperCase(),
    force,
    registrar: registrar?.trim(),
  };
}

async function run(): Promise<void> {
  const { ipoName, pan, force, registrar } = parseCliArgs(process.argv.slice(2));

  if (!ipoName || !pan) {
    console.error(
      [
        'Usage:',
        '  npm run test:allotment -- "<IPO Name>" <PAN>',
        '  npm run test:allotment -- --ipo "<IPO Name>" --pan <PAN> [--force] [--registrar kfintech|mufg|bigshare]',
      ].join('\n'),
    );
    process.exit(1);
  }

  try {
    await sequelize.authenticate();

    // 1. Try finding the IPO in DB by company_name or symbol
    const matchedIpos = await Ipo.findAll({
      where: {
        [Op.or]: [
          { companyName: { [Op.iLike]: `%${ipoName}%` } },
          { symbol: { [Op.iLike]: `%${ipoName}%` } },
        ],
      },
      include: [{ model: LookupDetail, as: 'status', attributes: ['id', 'code', 'displayName'] }],
      order: [['id', 'DESC']],
      limit: 10,
    });

    // Prefer an exact/closer match or one in ALLOTTED/LISTED status
    const targetLower = ipoName.toLowerCase();
    const matchedIpo =
      matchedIpos.find((i) => i.companyName.toLowerCase() === targetLower) ||
      matchedIpos.find((i) => i.symbol?.toLowerCase() === targetLower) ||
      matchedIpos.find((i) => i.status?.code === 'ALLOTTED' || i.status?.code === 'LISTED') ||
      matchedIpos[0];

    if (matchedIpo && !registrar) {
      const result = await allotmentService.checkPanAllotment(matchedIpo.id, pan, { force });
      console.log(
        JSON.stringify(
          {
            mode: 'DATABASE_IPO',
            ipoId: result.ipoId,
            ipoName: result.ipoName,
            pan: result.pan,
            status: result.status,
            applicantName: result.applicantName ?? null,
            applicationNumber: result.applicationNumber ?? null,
            sharesApplied: result.sharesApplied,
            sharesAllotted: result.sharesAllotted,
            dpidClientId: result.dpidClientId ?? null,
            registrar: result.registrar ?? null,
            registrarUrl: result.registrarUrl ?? null,
            source: result.source,
            checkedAt: result.checkedAt,
            message: result.message,
          },
          null,
          2,
        ),
      );
      return;
    }

    // 2. Fallback: query specified registrar OR search KFintech -> MUFG -> Bigshare directly by IPO name
    const providers = registrar
      ? [RegistrarFactory.getProvider(registrar)]
      : [new KFintechProvider(), new MufgProvider(), new BigshareProvider()];

    for (const provider of providers) {
      const check = await provider.isAllotmentDeclared(ipoName);
      if (check.isDeclared && check.matchedIpo) {
        const res = await provider.checkAllotmentByPan(check.matchedIpo.name, pan);
        console.log(
          JSON.stringify(
            {
              mode: 'DIRECT_REGISTRAR',
              ipoName: res.ipoName,
              pan: res.pan,
              status: res.status,
              applicantName: res.applicantName ?? null,
              applicationNumber: res.applicationNumber ?? null,
              sharesApplied: res.sharesApplied,
              sharesAllotted: res.sharesAllotted,
              dpidClientId: res.dpidClientId ?? null,
              source: provider.registrarType,
              message: res.rawMessage ?? null,
            },
            null,
            2,
          ),
        );
        return;
      }
    }

    console.log(
      JSON.stringify(
        {
          mode: matchedIpo ? 'DATABASE_IPO' : 'DIRECT_REGISTRAR',
          ipoName,
          pan,
          status: 'NOT_AVAILABLE',
          applicantName: null,
          applicationNumber: null,
          sharesApplied: 0,
          sharesAllotted: 0,
          message: `IPO "${ipoName}" was not found in DB or active KFintech/MUFG/Bigshare dropdown lists.`,
        },
        null,
        2,
      ),
    );
  } finally {
    await sequelize.close();
  }
}

run().catch((err) => {
  console.error('Allotment test script failed:', err);
  process.exit(1);
});
