// SPDX-License-Identifier: GPL-2.0-or-later
// The night each country sets off fireworks for itself: its independence or
// national day, as month * 100 + day. Where the celebration falls on the eve
// (Mexico's Grito), the eve is the date here. Countries whose day moves with a
// lunar calendar, or that have no such day, are left out and get none.
// Hand-maintained; corrections are welcome.

export const NATIONAL_DAYS: Record<string, number> = {
  AD: 908, AE: 1202, AF: 819, AG: 1101, AL: 1128, AM: 921, AO: 1111, AR: 709, AT: 1026, AU: 126,
  AZ: 528, BA: 301, BB: 1130, BD: 326, BE: 721, BF: 805, BG: 303, BH: 1216, BI: 701, BJ: 801,
  BN: 223, BO: 806, BR: 907, BS: 710, BT: 1217, BW: 930, BY: 703, BZ: 921, CA: 701, CD: 630,
  CF: 813, CG: 815, CH: 801, CI: 807, CL: 918, CM: 520, CN: 1001, CO: 720, CR: 915, CV: 705,
  CY: 1001, CZ: 1028, DE: 1003, DJ: 627, DK: 605, DM: 1103, DO: 227, DZ: 705, EC: 810, EE: 224,
  EG: 723, ER: 524, ES: 1012, ET: 528, FI: 1206, FJ: 1010, FM: 1103, FR: 714, GA: 817, GD: 207,
  GE: 526, GH: 306, GM: 218, GN: 1002, GQ: 1012, GR: 325, GT: 915, GW: 924, GY: 526, HN: 915,
  HR: 530, HT: 101, HU: 820, ID: 817, IE: 317, IN: 815, IQ: 1003, IR: 211, IS: 617, IT: 602,
  JM: 806, JO: 525, JP: 211, KE: 1212, KG: 831, KH: 1109, KI: 712, KM: 706, KN: 919, KP: 909,
  KR: 815, KW: 225, KZ: 1216, LA: 1202, LB: 1122, LC: 222, LI: 815, LK: 204, LR: 726, LS: 1004,
  LT: 216, LU: 623, LV: 1118, LY: 1224, MA: 1118, MC: 1119, MD: 827, ME: 713, MG: 626, MH: 501,
  MK: 908, ML: 922, MM: 104, MN: 711, MR: 1128, MT: 921, MU: 312, MV: 726, MW: 706, MX: 915,
  MY: 831, MZ: 625, NA: 321, NE: 803, NG: 1001, NI: 915, NL: 427, NO: 517, NR: 131, NZ: 206,
  OM: 1120, PA: 1103, PE: 728, PG: 916, PH: 612, PK: 814, PL: 1111, PS: 1115, PT: 610, PW: 1001,
  PY: 515, QA: 1218, RO: 1201, RS: 215, RU: 612, RW: 701, SA: 923, SB: 707, SC: 629, SD: 101,
  SE: 606, SG: 809, SI: 625, SK: 901, SL: 427, SM: 903, SN: 404, SO: 701, SR: 1125, SS: 709,
  ST: 712, SV: 915, SY: 417, SZ: 906, TD: 811, TG: 427, TH: 1205, TJ: 909, TL: 520, TM: 927,
  TN: 320, TO: 1104, TR: 1029, TT: 831, TV: 1001, TW: 1010, TZ: 1209, UA: 824, UG: 1009, UY: 825,
  UZ: 901, VC: 1027, VE: 705, VN: 902, VU: 730, WS: 601, YE: 522, ZA: 427, ZM: 1024, ZW: 418,
  // The United States and its territories.
  US: 704, AS: 704, GU: 704, MP: 704, PR: 704, VI: 704,
  // The United Kingdom has no national day; its fireworks night is the fifth of November.
  GB: 1105,
};
