#!/usr/bin/env python3
"""Build next year's tax pack from the CRA's own T4127 files (from the t4127-sources branch).

    python3 scripts/pack-from-cra.py <edition dir, e.g. 2027-jan> <previous pack json> <out json>

Takes every federal/provincial bracket, constant, basic amount, CPP/QPP, EI and QPIP value from the CSVs,
and the formula amounts that only appear in the guide's text (BPAF, BPAMB, Alberta K5P, BC and Ontario
tax reductions) from the PDF (needs `pdftotext`). Everything the CRA does not publish (Quebec income tax,
HSF, CNT, corporate and sales tax rates, dividend tax credits) is copied from the previous pack and listed
under "carried" in the summary so it can be checked against Revenu Québec and the provinces.

It also recomputes the CRA's K/KP constants from the brackets the way the engine does and fails if any
differs from the published value, and it prints the reference-check list for the new pack, which must still
get PDOC results before the pack is published.
"""
import csv, glob, json, math, os, re, subprocess, sys, datetime

src, prev_path, out_path = sys.argv[1:4]
prev = json.load(open(prev_path))
year = prev['year'] + 1
yy = str(year)[2:]
carried = []


def rows(pattern):
    path = glob.glob(os.path.join(src, pattern))[0]
    with open(path, encoding='latin-1') as f:
        return [[c.strip() for c in r] for r in csv.reader(f)]


def num(s):
    s = s.replace(',', '').replace('*', '').strip()
    return float(s) if re.fullmatch(r'-?\d+(\.\d+)?', s) else None


def clean(x):
    return int(x) if x is not None and float(x).is_integer() else x


# Table 8.1: rates, thresholds, constants
t81 = rows('rtsncmtrshldcnstnt-*.csv')
brackets, constants, cur = {}, {}, None
for r in t81[2:]:
    if r[0]:
        cur = 'federal' if r[0] == 'Federal' else r[0]
    kind = r[1]
    vals = [num(v) if v != '' else None for v in r[2:]]
    if kind == 'A':
        n = max(i for i, v in enumerate(vals) if v is not None or i == 0) + 1
        brackets[cur] = [{'from': clean(v or 0)} for v in vals[:n]]
    elif kind in ('R', 'V'):
        for b, v in zip(brackets[cur], vals):
            b['rate'] = v
    elif kind in ('K', 'KP'):
        constants[cur] = [v or 0 for v in vals[: len(brackets[cur])]]

# Table 8.2: other rates and amounts
t82 = rows('thrrtsmnts-*.csv')
other, cur = {}, None
for r in t82[2:]:
    if not r or not any(r):
        continue
    if r[0] and not r[0].startswith('*') and not r[0].startswith('Outside'):
        cur = r[0]
        other[cur] = {'basic': r[1], 'cea': num(r[5]), 's2': num(r[6]), 'surtax': []}
        if num(r[7]) is not None:
            other[cur]['surtax'].append({'threshold': clean(num(r[7])), 'rate': num(r[8])})
        other[cur]['abatement'] = num(r[9]) if len(r) > 9 else None
    elif cur and not r[0] and num(r[7] if len(r) > 7 else '') is not None:
        other[cur]['surtax'].append({'threshold': clean(num(r[7])), 'rate': num(r[8])})
for k in other:
    other[k]['surtax'] = [s for s in other[k]['surtax'] if s['threshold']]


def plan(pattern, label):
    for r in rows(pattern)[2:]:
        if r and r[0].startswith(label):
            return [num(v) for v in r[1:]]


ttl_c, ttl_q = plan('cpp-qpp-ttl-*.csv', 'CPP'), plan('cpp-qpp-ttl-*.csv', 'QPP')
br_c, br_q = plan('cpp-qpp-br-*.csv', 'CPP'), plan('cpp-qpp-br-*.csv', 'QPP')
s2_c = plan('cpp-qpp-scnd-addntl-*.csv', 'CPP')
ei_ca, ei_qc = plan('ei-*.csv', 'Canada'), plan('ei-*.csv', 'QC')
qpip = plan('qpip-*.csv', 'QC')

# Formula amounts that are only in the guide's text
pdf = glob.glob(os.path.join(src, '*.pdf'))[0]
txt = re.sub(r'\s+', ' ', subprocess.run(['pdftotext', pdf, '-'], capture_output=True, text=True).stdout)


def money(pattern):
    m = re.search(pattern, txt)
    if not m:
        sys.exit(f'PDF: pattern not found: {pattern}')
    return [clean(float(g.replace(',', ''))) for g in m.groups()]


bpaf_start, bpaf_max = money(r'Where NI\* ≤ \$([\d,]+), BPAF = \$([\d,]+)')
bpaf_end, bpaf_min = money(r'Where NI\* ≥ \$([\d,]+), BPAF = \$([\d,]+)')
mb_start, mb_max = money(r'Where NI\* ≤ \$([\d,]+), BPAMB = \$([\d,]+)')
mb_end, mb_min = money(r'Where NI\* ≥ \$([\d,]+), BPAMB = \$([\d,]+)')
ab_thr, ab_rate = money(r'K5P = \(\(K1P \+ K2P\*?\) – \$([\d,.]+)\) × ([\d.]+)')
bc_start, bc_max, bc_end, bc_rate = money(r'Where A ≤ \$([\d,]+), S is equal to the lesser of: \(i\) T4; \(ii\) \$([\d,]+) Where \$[\d,]+ < A ≤ \$([\d,]+), S is equal to the lesser of: .*?× ([\d.]+)%\]')
on_basic, = money(r'\[2 × \(\$(\d+) \+ Y\)\]')
on_dep, = money(r'\$(\d+) multiplied by the number of dependants under age 19')
if abs(bc_start + bc_max / (bc_rate / 100) - bc_end) > 1:
    sys.exit(f'BC reduction does not line up: {bc_start} + {bc_max}/{bc_rate}% != {bc_end}')

pack = json.loads(json.dumps(prev))
pack.update({
    'year': year,
    'version': f'{year}.01.1',
    'issued': datetime.date.today().isoformat(),
})
ed = re.search(r'(\d+)(?:st|nd|rd|th) Edition', txt)
pack['editions'] = {'cra': f'T4127 {ed.group(1)}th edition (January 1, {year})' if ed else f'T4127 January {year}', 'rq': prev['editions']['rq']}
pack['sources'][0] = {'label': f'CRA T4127 Payroll Deductions Formulas ({year})', 'url': 'https://www.canada.ca/en/revenue-agency/services/forms-publications/payroll/t4127-payroll-deductions-formulas.html'}

fed = pack['federal']
fed['brackets'] = brackets['federal']
fed['bpa'] = {'max': bpaf_max, 'min': bpaf_min, 'start': bpaf_start, 'end': bpaf_end}
fed['cea'] = clean(other['Federal']['cea'])
fed['qcAbatement'] = other['QC']['abatement']

ympe, exemption, _, rate_c = ttl_c[0], ttl_c[1], ttl_c[2], ttl_c[3]
pack['cpp'] = {'ympe': clean(ympe), 'exemption': clean(exemption), 'rate': rate_c, 'baseRate': br_c[1], 'yampe': clean(s2_c[1]), 'rate2': s2_c[3]}
pack['qpp'] = {'ympe': clean(ttl_q[0]), 'exemption': clean(ttl_q[1]), 'rate': ttl_q[3], 'baseRate': br_q[1], 'yampe': clean(s2_c[1]), 'rate2': s2_c[3]}
pack['ei'] = {'mie': clean(ei_ca[0]), 'rate': ei_ca[1], 'qcRate': ei_qc[1], 'employerFactor': round(ei_ca[2] / ei_ca[1], 6)}
pack['qpip'] = {'mie': clean(qpip[0]), 'employee': qpip[1], 'employer': qpip[2]}
# CNT uses the same maximum insurable earnings as QPIP (CNESST maximum).
pack['quebec']['cnt']['max'] = clean(qpip[0])

for prov, j in pack['jurisdictions'].items():
    j.pop('payroll', None)  # mid-year edition overrides end with the year
    if prov == 'QC':
        carried.append('QC income tax brackets and basic personal amount (Revenu Québec)')
        continue
    key = {'NU': 'NU'}.get(prov, prov)
    j['brackets'] = brackets[key]
    basic = other[prov]['basic'].replace('*', '').strip()
    if basic == 'BPAMB':
        j['bpa'] = {'max': mb_max, 'min': mb_min, 'start': mb_start, 'end': mb_end}
    elif basic == 'BPAYT':
        j['bpa'] = 'federal'
    else:
        j['bpa'] = clean(num(basic))
    if prov == 'ON':
        j['surtax'] = other['ON']['surtax']
        j['reduction'] = {'kind': 'ON', 'basic': on_basic, 'perDependant': on_dep}
    if prov == 'BC':
        j['reduction'] = {'kind': 'BC', 'max': bc_max, 'start': bc_start, 'end': bc_end}
    if prov == 'AB':
        j['supplementalCredit'] = {'threshold': ab_thr, 'rate': ab_rate}
    if prov == 'YT':
        j['cea'] = clean(other['YT']['cea'])

carried += ['Quebec employment deduction maximum, HSF rates/ceiling, 5,000/5,500-hour rule', 'Ontario Health Premium schedule',
            'corporate rates, sales tax and Quick Method rates, dividend tax credits (not in T4127)']


# Recompute K / KP like the engine (constantTax) and compare with the CRA's published constants
def bracket_tax(bs, income):
    t = 0.0
    for i, b in enumerate(bs):
        top = bs[i + 1]['from'] if i + 1 < len(bs) else float('inf')
        if income > b['from']:
            t += (min(income, top) - b['from']) * b['rate']
    return t


bad = []
for key, ks in constants.items():
    bs = brackets[key]
    for i, b in enumerate(bs):
        k = b['rate'] * b['from'] - bracket_tax(bs, b['from'])
        if math.floor(k + 0.5) != ks[i]:  # Math.round, like the engine
            bad.append(f'{key} bracket {i + 1}: computed K {k:.2f} vs CRA {ks[i]}')
if bad:
    sys.exit('Constants differ from the CRA:\n' + '\n'.join(bad))

json.dump(pack, open(out_path, 'w'), indent=2, ensure_ascii=False)
open(out_path, 'a').write('\n')
print(json.dumps({'year': year, 'constantsChecked': sum(len(v) for v in constants.values()), 'carried': carried}, indent=2))
