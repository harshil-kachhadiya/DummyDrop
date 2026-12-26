import type { LocaleId } from './locales';

/** Postal abbreviations of the states and provinces a generated identity can live in. */
const STATE_ABBREVIATIONS: Record<string, string> = {
  // India
  'Andhra Pradesh': 'AP',
  Bihar: 'BR',
  Chandigarh: 'CH',
  Delhi: 'DL',
  Gujarat: 'GJ',
  Karnataka: 'KA',
  Kerala: 'KL',
  'Madhya Pradesh': 'MP',
  Maharashtra: 'MH',
  Rajasthan: 'RJ',
  'Tamil Nadu': 'TN',
  Telangana: 'TS',
  'Uttar Pradesh': 'UP',
  'West Bengal': 'WB',
  // United States
  California: 'CA',
  Colorado: 'CO',
  Florida: 'FL',
  Georgia: 'GA',
  Illinois: 'IL',
  Massachusetts: 'MA',
  'New York': 'NY',
  Texas: 'TX',
  Washington: 'WA',
  // Canada
  Alberta: 'AB',
  'British Columbia': 'BC',
  Manitoba: 'MB',
  'Nova Scotia': 'NS',
  Ontario: 'ON',
  Quebec: 'QC',
  // Australia
  'Australian Capital Territory': 'ACT',
  'New South Wales': 'NSW',
  Queensland: 'QLD',
  'South Australia': 'SA',
  Tasmania: 'TAS',
  Victoria: 'VIC',
  'Western Australia': 'WA',
};

export const stateCode = (state: string): string | undefined => STATE_ABBREVIATIONS[state];

export interface CountryCodes {
  alpha2: string;
  alpha3: string;
  /** Other names the country is listed under. */
  also: readonly string[];
}

export const COUNTRY_CODES: Record<LocaleId, CountryCodes> = {
  IN: { alpha2: 'IN', alpha3: 'IND', also: ['Bharat'] },
  US: { alpha2: 'US', alpha3: 'USA', also: ['United States of America'] },
  GB: { alpha2: 'GB', alpha3: 'GBR', also: ['UK', 'Great Britain', 'England'] },
  CA: { alpha2: 'CA', alpha3: 'CAN', also: [] },
  AU: { alpha2: 'AU', alpha3: 'AUS', also: [] },
};
