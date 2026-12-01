import { Injectable, Logger } from '@nestjs/common';

export interface GeocodingResult {
  readonly latitude: number;
  readonly longitude: number;
  readonly formattedAddress: string;
}

export interface LocationAutocompleteResult {
  readonly id: string;
  readonly label: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly address: string;
  readonly city: string;
  readonly state: string;
  readonly country: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readCoordinate(value: unknown): number | null {
  const coordinate = typeof value === 'string' ? Number(value) : value;
  return typeof coordinate === 'number' && Number.isFinite(coordinate) ? coordinate : null;
}

function readAddress(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function readIdentifier(value: unknown): string | null {
  if (typeof value === 'string' || typeof value === 'number') {
    const identifier = String(value).trim();
    return identifier || null;
  }

  return null;
}

function firstAddressValue(address: Record<string, unknown>, keys: readonly string[]): string {
  for (const key of keys) {
    const value = readAddress(address[key]);
    if (value) {
      return value;
    }
  }

  return '';
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown error';
}

@Injectable()
export class GeocodingService {
  private readonly logger = new Logger(GeocodingService.name);
  private readonly apiKey: string;

  constructor() {
    this.apiKey = process.env.LOCATIONIQ_API_KEY ?? '';
  }

  async geocode(
    address: string,
    city: string,
    state: string,
    country: string,
  ): Promise<GeocodingResult | null> {
    if (!this.apiKey) {
      this.logger.warn('LOCATIONIQ_API_KEY is not configured; skipping geocoding');
      return null;
    }

    const fullAddress = [address, city, state, country].filter(Boolean).join(', ');
    if (!fullAddress) {
      return null;
    }

    const url = new URL('https://us1.locationiq.com/v1/search');
    url.searchParams.set('q', fullAddress);
    url.searchParams.set('key', this.apiKey);
    url.searchParams.set('format', 'json');
    url.searchParams.set('limit', '1');

    try {
      const response = await fetch(url.toString());
      if (!response.ok) {
        this.logger.warn(
          `LocationIQ geocoding failed for "${fullAddress}": ${response.status} ${response.statusText}`,
        );
        return null;
      }

      const data: unknown = await response.json();
      if (!Array.isArray(data) || data.length === 0 || !isRecord(data[0])) {
        this.logger.warn(`LocationIQ returned no results for "${fullAddress}"`);
        return null;
      }

      const latitude = readCoordinate(data[0]['lat']);
      const longitude = readCoordinate(data[0]['lon']);
      if (latitude === null || longitude === null) {
        this.logger.warn(`LocationIQ returned invalid coordinates for "${fullAddress}"`);
        return null;
      }

      const formattedAddress = readAddress(data[0]['display_name']) ?? fullAddress;
      this.logger.log(`Geocoded "${fullAddress}" to ${latitude}, ${longitude}`);

      return { latitude, longitude, formattedAddress };
    } catch (error: unknown) {
      this.logger.error(`LocationIQ geocoding request failed: ${errorText(error)}`);
      return null;
    }
  }

  async autocomplete(query: string): Promise<LocationAutocompleteResult[]> {
    const search = query.trim();
    if (!this.apiKey || search.length < 2) {
      return [];
    }

    const url = new URL('https://us1.locationiq.com/v1/autocomplete');
    url.searchParams.set('q', search);
    url.searchParams.set('key', this.apiKey);
    url.searchParams.set('format', 'json');
    url.searchParams.set('addressdetails', '1');
    url.searchParams.set('limit', '5');

    try {
      const response = await fetch(url.toString());
      if (!response.ok) {
        this.logger.warn(
          `LocationIQ autocomplete failed for "${search}": ${response.status} ${response.statusText}`,
        );
        return [];
      }

      const data: unknown = await response.json();
      if (!Array.isArray(data)) {
        return [];
      }

      return data.flatMap((item) => {
        if (!isRecord(item)) {
          return [];
        }

        const latitude = readCoordinate(item['lat']);
        const longitude = readCoordinate(item['lon']);
        const label = readAddress(item['display_name']);
        const id = readIdentifier(item['place_id']);
        if (latitude === null || longitude === null || !label || !id) {
          return [];
        }

        const address = isRecord(item['address']) ? item['address'] : {};
        const streetNumber = firstAddressValue(address, ['house_number']);
        const road = firstAddressValue(address, ['road', 'pedestrian', 'footway']);
        const placeName = firstAddressValue(address, [
          'name',
          'neighbourhood',
          'suburb',
          'quarter',
          'residential',
        ]);
        const street =
          [streetNumber, road].filter(Boolean).join(' ') ||
          placeName ||
          label.split(',')[0].trim();

        return [
          {
            id,
            label,
            latitude,
            longitude,
            address: street,
            city: firstAddressValue(address, ['city', 'town', 'village', 'municipality']),
            state: firstAddressValue(address, ['state', 'region']),
            country: firstAddressValue(address, ['country']),
          },
        ];
      });
    } catch (error: unknown) {
      this.logger.error(`LocationIQ autocomplete request failed: ${errorText(error)}`);
      return [];
    }
  }

  async getStaticMap(latitude: number, longitude: number): Promise<Buffer | null> {
    if (!this.apiKey) {
      this.logger.warn('LOCATIONIQ_API_KEY is not configured; skipping static map');
      return null;
    }

    const url = new URL('https://maps.locationiq.com/v3/staticmap');
    url.searchParams.set('key', this.apiKey);
    url.searchParams.set('center', `${latitude},${longitude}`);
    url.searchParams.set('zoom', '13');
    url.searchParams.set('size', '640x320');
    url.searchParams.set('markers', `${latitude},${longitude}`);
    url.searchParams.set('format', 'png');

    try {
      const response = await fetch(url.toString());
      if (!response.ok) {
        this.logger.warn(
          `LocationIQ static map failed: ${response.status} ${response.statusText}`,
        );
        return null;
      }

      const image = Buffer.from(await response.arrayBuffer());
      return image.length > 0 ? image : null;
    } catch (error: unknown) {
      this.logger.error(`LocationIQ static map request failed: ${errorText(error)}`);
      return null;
    }
  }
}
