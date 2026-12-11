'use client';

import { useEffect, useState, useMemo } from 'react';
import Image from 'next/image';
import Link from 'next/link';

// ── Read-only investor logo for dashboard cards ───────────────────────────────
function LeadLogoSmall({ firmName }: { firmName: string }) {
  const slug = firmName.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
  const [imgFailed, setImgFailed] = useState(false);
  const [hovered, setHovered]     = useState(false);

  return (
    <span
      className="relative inline-flex items-center"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {imgFailed ? (
        <span className="text-[10px] text-gray-400 leading-tight">{firmName}</span>
      ) : (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={`/api/investor-logos/${slug}`}
          alt={firmName}
          className="object-contain"
          style={{ maxHeight: '14px', maxWidth: '56px', width: 'auto', height: 'auto' }}
          onError={() => setImgFailed(true)}
        />
      )}
      {hovered && (
        <span className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 z-50 pointer-events-none">
          <span className="block whitespace-nowrap bg-white border border-gray-200 shadow-md rounded-md px-2 py-1 text-xs font-medium text-gray-800">
            {firmName}
          </span>
        </span>
      )}
    </span>
  );
}
import {
  Company,
  fmtUSD, fmtUSDRoundM, fmtUSDFull, fmtPct, fmtMOIC, toSlug,
  isSafe,
} from './lib/portfolio';

// ── Main component ────────────────────────────────────────────────────────────
export default function Home() {
  type FundAUMRow = {
    label: string;
    committed: number;
    called: number;
    uncalled: number;
    residualValue: number;
    fundAUM: number;
  };

  const [companies, setCompanies]           = useState<Company[]>([]);
  const [fundSizes, setFundSizes]           = useState({ ac1: 0, ac2: 0, ac3: 0, aces0: 0, aces1: 0 });
  const [fundAUMBreakdown, setFundAUMBreakdown] = useState<FundAUMRow[]>([]);
  const [loading, setLoading]               = useState(true);
  const [fundFilter, setFundFilter]         = useState('All');
  const [catFilter, setCatFilter]           = useState('All');
  const [coinvestorFilter, setCoinvestorFilter] = useState('All');
  const [locationFilter, setLocationFilter]     = useState('All');
  const [expanded, setExpanded]             = useState<Set<string>>(new Set());

  useEffect(() => {
    fetch('/api/portfolio')
      .then((r) => r.json())
      .then((data) => {
        setCompanies(data.companies || []);
        setFundSizes(data.fundSizes || { ac1: 0, ac2: 0, ac3: 0, aces0: 0, aces1: 0 });
        setFundAUMBreakdown(data.fundAUMBreakdown || []);
        setLoading(false);
      });
  }, []);

  const toggleExpand = (name: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      next.has(name) ? next.delete(name) : next.add(name);
      return next;
    });

  // ── Firm AUM — sourced from Track Record summary tab via API ─────────────
  // fundAUMBreakdown is pre-computed server-side:
  //   committed = Committed/Paid-In Capital from Track Record
  //   residualValue = portfolio RV + investable cash (true funds via IRR totals; SPVs via tranche sum)
  //   uncalled = max(0, committed − called) for true funds; 0 for SPV funds
  //   fundAUM = residualValue + uncalled
  const firmAUM = fundAUMBreakdown.reduce((s, f) => s + f.fundAUM, 0);

  // ── Filter ────────────────────────────────────────────────────────────────
  // Returns the NAV (residual value) in a company that counts under the current
  // fund filter. Used both for filtering and for sort order.
  const investedUnderFilter = (c: Company) => {
    if (fundFilter === 'AC1')        return c.ac1Investment;
    if (fundFilter === 'AC2')        return c.ac2Investment;
    if (fundFilter === 'AC3')        return c.ac3Investment;
    if (fundFilter === 'Catalyst 0') return c.catalystInvestment;
    if (fundFilter === 'ACES 0')     return c.aces0Investment;
    if (fundFilter === 'ACES 1')     return c.aces1Investment;
    return c.ac1Investment + c.ac2Investment + c.ac3Investment + c.catalystInvestment + c.aces0Investment + c.aces1Investment;
  };

  // NAV (residual value) under the current fund filter — used for sort order.
  const navUnderFilter = (c: Company) => {
    if (fundFilter === 'AC1')        return c.ac1ResidualValue;
    if (fundFilter === 'AC2')        return c.ac2ResidualValue;
    if (fundFilter === 'AC3')        return c.ac3ResidualValue;
    if (fundFilter === 'Catalyst 0') return c.catalystResidualValue;
    if (fundFilter === 'ACES 0')     return c.aces0ResidualValue;
    if (fundFilter === 'ACES 1')     return c.aces1ResidualValue;
    return c.ac1ResidualValue + c.ac2ResidualValue + c.ac3ResidualValue + c.catalystResidualValue + c.aces0ResidualValue + c.aces1ResidualValue;
  };

  // Extract "City, ST" from an address string.
  // Handles: "Street, Suite 400, City, ST ZIP", "City, ST", "Street, City, ST", "Paris, FR"
  const extractCityState = (address: string): string => {
    if (!address) return '';
    const parts = address.split(',').map((s) => s.trim());
    // Find the state/country code part: 2 letters (any case), optionally followed by ZIP
    for (let i = 0; i < parts.length; i++) {
      if (/^[A-Za-z]{2}(\s+\d{5}(-\d{4})?)?$/.test(parts[i]) && parts[i].length <= 8) {
        const state = parts[i].replace(/\s+\d{5}(-\d{4})?$/, '').trim().toUpperCase();
        // Walk backwards to find the city (skip suite/floor/unit/digits-only parts)
        for (let j = i - 1; j >= 0; j--) {
          const candidate = parts[j];
          if (/suite|floor|ste\b|fl\b|unit|apt\b|#/i.test(candidate)) continue;
          if (/^\d/.test(candidate)) continue; // street number
          return `${candidate}, ${state}`;
        }
      }
    }
    // Fallback: 2-part address with no digits in first → "City, Region"
    if (parts.length === 2 && !/\d/.test(parts[0])) return `${parts[0]}, ${parts[1]}`;
    // Fallback: if first part has digits (street), use second part
    if (/\d/.test(parts[0]) && parts[1]) return parts[1].trim();
    return parts[0].trim();
  };

  // Collect unique "City, ST" values from company addresses, sorted by state then city
  const allCities = useMemo(() => {
    const set = new Set<string>();
    for (const c of companies) {
      if (!c.address) continue;
      const cityState = extractCityState(c.address);
      if (cityState) set.add(cityState);
    }
    return Array.from(set).sort((a, b) => {
      const stateA = a.split(',')[1]?.trim() ?? '';
      const stateB = b.split(',')[1]?.trim() ?? '';
      if (stateA !== stateB) return stateA.localeCompare(stateB);
      return a.localeCompare(b);
    });
  }, [companies]);

  // Collect all unique investors (leads + co-investors) across every company's tranches
  const allCoInvestors = useMemo(() => {
    const set = new Set<string>();
    for (const c of companies) {
      const allTranches = [
        ...(c.ac1Tranches || []),
        ...(c.ac2Tranches || []),
        ...(c.ac3Tranches || []),
        ...(c.catalystTranches || []),
        ...(c.aces0Tranches || []),
        ...(c.aces1Tranches || []),
      ];
      for (const t of allTranches) {
        (t.leadInvestor || '').split(',').map((s: string) => s.trim()).filter(Boolean)
          .forEach((name: string) => set.add(name));
        (t.notableCoInvestors || '').split(',').map((s: string) => s.trim()).filter(Boolean)
          .forEach((name: string) => set.add(name));
      }
    }
    return Array.from(set)
      .filter((name) => name.toLowerCase() !== 'also capital')
      .sort();
  }, [companies]);

  const getAllTranches = (c: Company) => [
    ...(c.ac1Tranches || []),
    ...(c.ac2Tranches || []),
    ...(c.ac3Tranches || []),
    ...(c.catalystTranches || []),
    ...(c.aces0Tranches || []),
    ...(c.aces1Tranches || []),
  ];

  const filtered = companies
    .filter((c) => {
      const fundOk =
        fundFilter === 'All' ||
        (fundFilter === 'AC1'      && c.ac1Investment > 0)      ||
        (fundFilter === 'AC2'      && c.ac2Investment > 0)      ||
        (fundFilter === 'AC3'      && c.ac3Investment > 0)      ||
        (fundFilter === 'Catalyst 0' && c.catalystInvestment > 0) ||
        (fundFilter === 'ACES 0'   && c.aces0Investment > 0)    ||
        (fundFilter === 'ACES 1'   && c.aces1Investment > 0);
      // Split comma-separated categories (e.g. "Scout Fund '26, Ecosystem") and match any
      const cats = (c.category || '').split(',').map((s: string) => s.trim().toLowerCase());
      const catOk =
        catFilter === 'All' ||
        cats.some((cat) => cat === catFilter.toLowerCase()) ||
        (catFilter.toLowerCase() === 'ecosystem' && cats.some((cat) => cat.includes('scout fund')));
      const splitNames = (csv: string) => (csv || '').split(',').map((s: string) => s.trim());
      const coinvestorOk =
        coinvestorFilter === 'All' ||
        getAllTranches(c).some((t) =>
          splitNames(t.leadInvestor).includes(coinvestorFilter) ||
          splitNames(t.notableCoInvestors).includes(coinvestorFilter)
        );
      const locationOk =
        locationFilter === 'All' ||
        extractCityState(c.address || '') === locationFilter;
      return fundOk && catOk && coinvestorOk && locationOk;
    })
    .sort((a, b) => navUnderFilter(b) - navUnderFilter(a));

  // ── Portfolio stats ───────────────────────────────────────────────────────
  const fundKeys = [
    { key: 'AC1',        inv: 'ac1Investment',       val: 'ac1CurrentValue',       res: 'ac1ResidualValue'       },
    { key: 'AC2',        inv: 'ac2Investment',       val: 'ac2CurrentValue',       res: 'ac2ResidualValue'       },
    { key: 'AC3',        inv: 'ac3Investment',       val: 'ac3CurrentValue',       res: 'ac3ResidualValue'       },
    { key: 'Catalyst 0', inv: 'catalystInvestment',  val: 'catalystCurrentValue',  res: 'catalystResidualValue'  },
    { key: 'ACES 0',     inv: 'aces0Investment',     val: 'aces0CurrentValue',     res: 'aces0ResidualValue'     },
    { key: 'ACES 1',     inv: 'aces1Investment',     val: 'aces1CurrentValue',     res: 'aces1ResidualValue'     },
  ] as const;

  const fundStatRows = fundKeys
    .filter(({ key }) => fundFilter === 'All' || fundFilter === key)
    .map(({ key, inv, val, res }) => {
      let invested = 0, totalVal = 0, residual = 0;
      for (const c of filtered) {
        invested  += (c as never)[inv]  as number;
        totalVal  += (c as never)[val]  as number;
        residual  += (c as never)[res]  as number;
      }
      const realized = totalVal - residual;
      return { label: key, invested, realized, residual, totalVal };
    })
    .filter((r) => r.invested > 0 || r.totalVal > 0);

  const totalInvested = fundStatRows.reduce((s, r) => s + r.invested, 0);
  const totalValue    = fundStatRows.reduce((s, r) => s + r.totalVal, 0);
  const portfolioMOIC = totalInvested > 0 ? totalValue / totalInvested : 0;

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-gray-400 text-lg">Loading portfolio…</p>
      </div>
    );
  }

  return (
    <main className="min-h-screen px-8 py-10 max-w-7xl mx-auto">

      {/* ── Header ── */}
      <div className="mb-8">
        <Image
          src="/logos/ac-logo.png"
          alt="Also Capital"
          width={52}
          height={52}
          className="object-contain mb-4"
        />
      </div>

      {/* ── Portfolio Stats ── */}
      <div className="grid grid-cols-5 gap-4 mb-10">
        {/* Companies */}
        <div className="border border-gray-200 rounded-xl p-5">
          <p className="text-xs uppercase tracking-wide mb-1" style={{ color: '#898781' }}>Companies</p>
          <p className="text-2xl font-medium" style={{ color: '#52514E' }}>{filtered.length}</p>
        </div>
        {/* Total Invested */}
        <div className="border border-gray-200 rounded-xl p-5 relative group">
          <p className="text-xs uppercase tracking-wide mb-1" style={{ color: '#898781' }}>Total Invested</p>
          <p className="text-2xl font-medium" style={{ color: '#52514E' }} title={fmtUSDFull(totalInvested)}>{fmtUSDRoundM(totalInvested)}</p>
          <div className="absolute top-full left-0 mt-2 z-50 w-72 bg-white border border-gray-200 rounded-xl shadow-lg p-4 opacity-0 invisible pointer-events-none group-hover:opacity-100 group-hover:visible transition-opacity duration-150">
            <p className="text-xs uppercase tracking-wide mb-3" style={{ color: '#898781' }}>By fund</p>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs uppercase tracking-wide" style={{ color: '#898781' }}>
                  <th className="text-left font-normal pb-2">Fund</th>
                  <th className="text-right font-normal pb-2">Invested</th>
                </tr>
              </thead>
              <tbody>
                {fundStatRows.map((r) => (
                  <tr key={r.label} style={{ color: '#52514E' }}>
                    <td className="py-1 pr-3">{r.label}</td>
                    <td className="text-right py-1">{fmtUSDFull(r.invested)}</td>
                  </tr>
                ))}
                <tr className="border-t border-gray-200 font-semibold" style={{ color: '#52514E' }}>
                  <td className="pt-2 pr-3">Total</td>
                  <td className="text-right pt-2">{fmtUSDFull(totalInvested)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Total Value */}
        <div className="border border-gray-200 rounded-xl p-5 relative group">
          <p className="text-xs uppercase tracking-wide mb-1" style={{ color: '#898781' }}>Total Value</p>
          <p className="text-2xl font-medium" style={{ color: '#52514E' }} title={fmtUSDFull(totalValue)}>{fmtUSDRoundM(totalValue)}</p>
          <div className="absolute top-full left-0 mt-2 z-50 w-[32rem] bg-white border border-gray-200 rounded-xl shadow-lg p-4 opacity-0 invisible pointer-events-none group-hover:opacity-100 group-hover:visible transition-opacity duration-150">
            <p className="text-xs uppercase tracking-wide mb-3" style={{ color: '#898781' }}>By fund</p>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs uppercase tracking-wide" style={{ color: '#898781' }}>
                  <th className="text-left font-normal pb-2">Fund</th>
                  <th className="text-right font-normal pb-2">Realized Value</th>
                  <th className="text-right font-normal pb-2">Residual Value</th>
                  <th className="text-right font-normal pb-2">Total Value</th>
                </tr>
              </thead>
              <tbody>
                {fundStatRows.map((r) => (
                  <tr key={r.label} style={{ color: '#52514E' }}>
                    <td className="py-1 pr-3">{r.label}</td>
                    <td className="text-right py-1" style={{ color: '#898781' }}>{fmtUSDFull(r.realized)}</td>
                    <td className="text-right py-1" style={{ color: '#898781' }}>{fmtUSDFull(r.residual)}</td>
                    <td className="text-right py-1 font-medium">{fmtUSDFull(r.totalVal)}</td>
                  </tr>
                ))}
                <tr className="border-t border-gray-200 font-semibold" style={{ color: '#52514E' }}>
                  <td className="pt-2 pr-3">Total</td>
                  <td className="text-right pt-2">{fmtUSDFull(fundStatRows.reduce((s, r) => s + r.realized, 0))}</td>
                  <td className="text-right pt-2">{fmtUSDFull(fundStatRows.reduce((s, r) => s + r.residual, 0))}</td>
                  <td className="text-right pt-2">{fmtUSDFull(totalValue)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Portfolio MOIC */}
        <div className="border border-gray-200 rounded-xl p-5">
          <p className="text-xs uppercase tracking-wide mb-1" style={{ color: '#898781' }}>Portfolio MOIC</p>
          <p className="text-2xl font-medium" style={{ color: '#52514E' }}>{fmtMOIC(portfolioMOIC)}</p>
        </div>
        <div className="border border-gray-200 rounded-xl p-5 relative group">
          <p className="text-xs uppercase tracking-wide mb-1" style={{ color: '#898781' }}>Firm AUM</p>
          <p className="text-2xl font-medium" style={{ color: '#52514E' }} title={fmtUSDFull(firmAUM)}>{fmtUSDRoundM(firmAUM)}</p>

          {/* Hover breakdown — 7-column AUM table */}
          <div
            className="
              absolute top-full right-0 mt-2 z-50 w-[38rem]
              bg-white border border-gray-200 rounded-xl shadow-lg p-4
              opacity-0 invisible pointer-events-none
              group-hover:opacity-100 group-hover:visible
              transition-opacity duration-150
            "
          >
            <p className="text-xs uppercase tracking-wide mb-3" style={{ color: '#898781' }}>
              AUM Breakdown
            </p>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs uppercase tracking-wide" style={{ color: '#898781' }}>
                  <th className="text-left font-normal pb-2">Fund</th>
                  <th className="text-right font-normal pb-2">Residual Value</th>
                  <th className="text-right font-normal pb-2">Uncalled Capital</th>
                  <th className="text-right font-normal pb-2">Fund AUM</th>
                </tr>
              </thead>
              <tbody>
                {fundAUMBreakdown.map((row) => (
                  <tr key={row.label} style={{ color: '#52514E' }}>
                    <td className="py-1 pr-3">{row.label}</td>
                    <td className="text-right py-1">{fmtUSDFull(row.residualValue)}</td>
                    <td className="text-right py-1" style={{ color: '#898781' }}>{row.uncalled > 0 ? fmtUSDFull(row.uncalled) : '—'}</td>
                    <td className="text-right py-1 font-medium">{fmtUSDFull(row.fundAUM)}</td>
                  </tr>
                ))}
                <tr className="border-t border-gray-200 font-semibold" style={{ color: '#52514E' }}>
                  <td className="pt-2 pr-3">Firm AUM</td>
                  <td className="text-right pt-2">
                    {fmtUSDFull(fundAUMBreakdown.reduce((s, f) => s + f.residualValue, 0))}
                  </td>
                  <td className="text-right pt-2" style={{ color: '#898781' }}>
                    {fmtUSDFull(fundAUMBreakdown.reduce((s, f) => s + f.uncalled, 0))}
                  </td>
                  <td className="text-right pt-2">{fmtUSDFull(firmAUM)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* ── Filters ── */}
      <div className="mb-8 space-y-2">
        {/* Row 1: fund + category buttons */}
        <div className="flex items-center gap-2 flex-wrap">
          {['All', 'AC1', 'AC2', 'AC3', 'Catalyst 0', 'ACES 0', 'ACES 1'].map((f) => (
            <button
              key={f}
              onClick={() => setFundFilter(f)}
              className="px-4 py-1.5 rounded-full text-sm border transition-colors"
              style={fundFilter === f
                ? { background: '#52514E', color: 'white', borderColor: '#52514E' }
                : { background: 'white', color: '#52514E', borderColor: '#D5D3CE' }}
            >
              {f}
            </button>
          ))}
          <div className="w-px h-6 mx-1" style={{ background: '#D5D3CE' }} />
          {['All', 'Core', 'Ecosystem'].map((c) => (
            <button
              key={c}
              onClick={() => setCatFilter(c)}
              className="px-4 py-1.5 rounded-full text-sm border transition-colors"
              style={catFilter === c
                ? { background: '#52514E', color: 'white', borderColor: '#52514E' }
                : { background: 'white', color: '#52514E', borderColor: '#D5D3CE' }}
            >
              {c}
            </button>
          ))}
        </div>
        {/* Row 2: dropdown filters */}
        <div className="flex items-center gap-2">
          {allCoInvestors.length > 0 && (
            <select
              value={coinvestorFilter}
              onChange={(e) => setCoinvestorFilter(e.target.value)}
              className="px-4 py-1.5 rounded-full text-sm border transition-colors cursor-pointer focus:outline-none"
              style={coinvestorFilter !== 'All'
                ? { background: '#52514E', color: 'white', borderColor: '#52514E' }
                : { background: 'white', color: '#52514E', borderColor: '#D5D3CE' }}
            >
              <option value="All">Co-Investor</option>
              {allCoInvestors.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          )}
          {allCities.length > 0 && (
            <select
              value={locationFilter}
              onChange={(e) => setLocationFilter(e.target.value)}
              className="px-4 py-1.5 rounded-full text-sm border transition-colors cursor-pointer focus:outline-none"
              style={locationFilter !== 'All'
                ? { background: '#52514E', color: 'white', borderColor: '#52514E' }
                : { background: 'white', color: '#52514E', borderColor: '#D5D3CE' }}
            >
              <option value="All">Location</option>
              {allCities.map((city) => (
                <option key={city} value={city}>{city}</option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* ── Company Grid ── */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filtered.map((company) => {
          const slug   = toSlug(company.name);
          const isOpen = expanded.has(company.name);

          const funds = [
            { label: 'AC1',      investment: company.ac1Investment,      value: company.ac1CurrentValue,      moic: company.ac1MOIC,      ownership: company.ac1Ownership,      shares: company.ac1Shares,      safeCap: company.ac1SafeCap      },
            { label: 'AC2',      investment: company.ac2Investment,      value: company.ac2CurrentValue,      moic: company.ac2MOIC,      ownership: company.ac2Ownership,      shares: company.ac2Shares,      safeCap: company.ac2SafeCap      },
            { label: 'AC3',      investment: company.ac3Investment,      value: company.ac3CurrentValue,      moic: company.ac3MOIC,      ownership: company.ac3Ownership,      shares: company.ac3Shares,      safeCap: company.ac3SafeCap      },
            { label: 'Catalyst 0', investment: company.catalystInvestment, value: company.catalystCurrentValue, moic: company.catalystMOIC, ownership: company.catalystOwnership, shares: company.catalystShares, safeCap: company.catalystSafeCap },
            { label: 'ACES 0',  investment: company.aces0Investment,    value: company.aces0CurrentValue,    moic: company.aces0MOIC,    ownership: company.aces0Ownership,    shares: company.aces0Shares,    safeCap: company.aces0SafeCap    },
            { label: 'ACES 1',  investment: company.aces1Investment,    value: company.aces1CurrentValue,    moic: company.aces1MOIC,    ownership: company.aces1Ownership,    shares: company.aces1Shares,    safeCap: company.aces1SafeCap    },
          ].filter((f) => f.investment > 0);

          const companyInvested  = funds.reduce((s, f) => s + f.investment, 0);
          const companyValue     = funds.reduce((s, f) => s + f.value, 0);
          const companyOwnership = funds.reduce((s, f) => s + f.ownership, 0);
          const companyMOIC = companyInvested > 0 ? companyValue / companyInvested : 0;
          const companyNAV = company.ac1ResidualValue + company.ac2ResidualValue + company.ac3ResidualValue +
            company.catalystResidualValue + company.aces0ResidualValue + company.aces1ResidualValue;

          // Collect unique lead investors across all tranches for this company
          const leadNames = Array.from(new Set(
            getAllTranches(company)
              .flatMap((t) => (t.leadInvestor || '').split(',').map((s: string) => s.trim()).filter(Boolean))
          ));

          return (
            <div
              key={company.name}
              className="rounded-xl transition-all duration-150 flex flex-col"
              style={{ background: 'rgba(250, 243, 224, 0.5)', border: '0.5px solid #D5D3CE' }}
            >
              {/* Clickable area → company detail page */}
              <Link
                href={`/company/${slug}`}
                className="p-5 pb-3 flex flex-col flex-1"
              >
                {/* Card header */}
                <div className="flex items-start gap-3 mb-4">
                  {company.website ? (
                    <a
                      href={company.website.startsWith('http') ? company.website : `https://${company.website}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0 overflow-hidden transition-colors"
                      style={{ background: 'white', border: '0.5px solid #D5D3CE' }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={`/api/logos/${slug}`}
                        alt={company.name}
                        className="h-10 w-10 object-contain"
                        onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                      />
                    </a>
                  ) : (
                    <div
                      className="w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0 overflow-hidden"
                      style={{ background: 'white', border: '0.5px solid #D5D3CE' }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={`/api/logos/${slug}`}
                        alt={company.name}
                        className="h-10 w-10 object-contain"
                        onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                      />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <h2 className="font-semibold truncate" style={{ color: '#52514E' }}>{company.name}</h2>
                    {company.website && (
                      <p className="text-xs truncate" style={{ color: '#898781' }}>
                        {company.website.replace(/^https?:\/\//, '')}
                      </p>
                    )}
                  </div>
                  {leadNames.length > 0 && (
                    <div className="flex gap-1.5 flex-wrap justify-end shrink-0 max-w-[160px]">
                      {leadNames.slice(0, 5).map((name) => (
                        <LeadLogoSmall key={name} firmName={name} />
                      ))}
                    </div>
                  )}
                </div>

                {/* Tags */}
                <div className="flex gap-1.5 flex-wrap mb-4">
                  {funds.map((f) => (
                    <span
                      key={f.label}
                      className="text-xs px-2 py-0.5 rounded-full font-medium"
                      style={{ background: 'white', color: '#9A7B2F', border: '0.5px solid #D5D3CE' }}
                    >
                      {f.label}
                    </span>
                  ))}
                  {company.category && company.category.split(',').map((cat) => cat.trim()).filter(Boolean).map((cat) => (
                    <span
                      key={cat}
                      className="text-xs px-2 py-0.5 rounded-full font-medium"
                      style={{ background: 'white', color: '#9A7B2F', border: '0.5px solid #D5D3CE' }}
                    >
                      {cat}
                    </span>
                  ))}
                </div>

                {/* Company-level summary stats */}
                <div className="grid grid-cols-5 gap-1">
                  <div>
                    <p className="text-[10px] leading-tight" style={{ color: '#898781' }}>Invested</p>
                    <p className="text-sm font-medium" style={{ color: '#9A7B2F' }}>{fmtUSDRoundM(companyInvested)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] leading-tight" style={{ color: '#898781' }}>Ownership</p>
                    <p className="text-sm font-medium" style={{ color: '#9A7B2F' }}>{fmtPct(companyOwnership)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] leading-tight" style={{ color: '#898781' }}>MOIC</p>
                    <p className="text-sm font-medium" style={{ color: '#9A7B2F' }}>{fmtMOIC(companyMOIC)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] leading-tight" style={{ color: '#898781' }}>NAV</p>
                    <p className="text-sm font-semibold" style={{ color: '#9A7B2F' }}>{fmtUSDRoundM(companyNAV)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] leading-tight" style={{ color: '#898781' }}>Stage</p>
                    {company.currentStage ? (
                      <p className="text-sm font-medium" style={{ color: '#9A7B2F' }}>{company.currentStage}</p>
                    ) : (
                      <p className="text-sm" style={{ color: 'rgba(137,135,129,0.4)' }}>—</p>
                    )}
                  </div>
                </div>
              </Link>

              {/* Fund breakdown toggle (below the clickable area) */}
              <div className="px-5 pb-4">
                <button
                  onClick={(e) => {
                    e.preventDefault();
                    toggleExpand(company.name);
                  }}
                  className="text-xs text-left"
                  style={{ color: '#898781' }}
                >
                  {isOpen ? '▲ Hide' : '▼ Show'} fund breakdown
                </button>

                {isOpen && (
                  <div className="space-y-2 mt-2">
                    {funds.map((f) => {
                      const safe = isSafe(f.shares, f.safeCap);

                      return (
                        <div key={f.label} className="rounded-lg p-3" style={{ background: 'white', border: '0.5px solid #D5D3CE' }}>
                          <div className="flex items-center justify-between mb-2">
                            <span className="text-xs font-semibold" style={{ color: '#9A7B2F' }}>{f.label}</span>
                            {safe && (
                              <span className="text-xs px-1.5 py-0.5 rounded bg-blue-50 text-blue-500 font-medium">
                                SAFE
                              </span>
                            )}
                          </div>
                          <div className="grid grid-cols-3 gap-2">
                            <div>
                              <p className="text-xs" style={{ color: '#898781' }}>Invested</p>
                              <p className="text-xs font-medium" style={{ color: '#9A7B2F' }}>{fmtUSDRoundM(f.investment)}</p>
                            </div>
                            <div>
                              <p className="text-xs" style={{ color: '#898781' }}>Ownership</p>
                              <p className="text-xs font-medium" style={{ color: '#9A7B2F' }}>{fmtPct(f.ownership)}</p>
                            </div>
                            <div>
                              <p className="text-xs" style={{ color: '#898781' }}>MOIC</p>
                              <p className="text-xs font-medium" style={{ color: '#9A7B2F' }}>{fmtMOIC(f.moic)}</p>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {filtered.length === 0 && (
        <div className="text-center py-20 text-gray-400">
          No companies match the selected filters.
        </div>
      )}
    </main>
  );
}
