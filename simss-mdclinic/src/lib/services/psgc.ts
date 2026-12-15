const BASE_URL = 'https://psgc.gitlab.io/api/';

export interface Region {
  code: string;
  name: string;
  regionName?: string;
  islandGroupCode?: string;
  psgcCode?: string;
}

export interface Province {
  code: string;
  name: string;
  regionCode?: string;
  islandGroupCode?: string;
  psgcCode?: string;
}

export interface CityMunicipality {
  code: string;
  name: string;
  oldName?: string;
  isCapital?: boolean;
  isCity?: boolean;
  isMunicipality?: boolean;
  provinceCode?: string;
  regionCode?: string;
  psgcCode?: string;
}

export interface Barangay {
  code: string;
  name: string;
  oldName?: string;
  cityCode?: string;
  municipalityCode?: string;
  provinceCode?: string;
  regionCode?: string;
  psgcCode?: string;
}

/* NCR has no province level. The virtual entry keeps the cascade uniform, so
   the form never has to special-case "region with no provinces". */
export const NCR_CODE = '130000000';
const NCR_VIRTUAL_PROVINCE: Province = {
  code: 'NCR',
  name: 'Metro Manila (NCR)',
  regionCode: NCR_CODE,
};

/* Codes are fixed-width strings with leading zeros - never parse them as
   numbers, or barangay 0012345678 becomes 12345678 and resolves to nothing. */
async function getJson<T>(path: string, label: string): Promise<T[]> {
  try {
    const res = await fetch(`${BASE_URL}${path}`, { next: { revalidate: 86400 } });
    if (!res.ok) {
      console.error(`psgc: ${label} returned ${res.status}`);
      return [];
    }
    const data = (await res.json()) as T[];
    return data.sort((a: any, b: any) => a.name.localeCompare(b.name));
  } catch (err) {
    console.error(`psgc: ${label} failed`, err);
    return [];
  }
}

export async function getRegions(): Promise<Region[]> {
  return getJson<Region>('regions/', 'getRegions');
}

export async function getProvincesByRegion(regionCode: string): Promise<Province[]> {
  if (regionCode === NCR_CODE) return [NCR_VIRTUAL_PROVINCE];
  return getJson<Province>(`regions/${regionCode}/provinces/`, 'getProvincesByRegion');
}

/** NCR goes straight from region to city, with no province in between. */
export async function getCities(regionCode: string, provinceCode: string | null): Promise<CityMunicipality[]> {
  if (regionCode === NCR_CODE || provinceCode === 'NCR') {
    return getJson<CityMunicipality>(`regions/${regionCode}/cities/`, 'getCitiesByRegion');
  }
  if (!provinceCode) return [];
  return getJson<CityMunicipality>(
    `provinces/${provinceCode}/cities-municipalities/`,
    'getCitiesByProvince',
  );
}

export async function getBarangays(cityCode: string): Promise<Barangay[]> {
  return getJson<Barangay>(
    `cities-municipalities/${cityCode}/barangays/`,
    'getBarangaysByCity',
  );
}
