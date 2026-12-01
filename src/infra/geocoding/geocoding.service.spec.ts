import { GeocodingService } from './geocoding.service';

describe('GeocodingService', () => {
  let service: GeocodingService;
  let fetchMock: jest.Mock;
  let originalFetch: PropertyDescriptor | undefined;
  let originalApiKey: string | undefined;

  beforeEach(() => {
    originalApiKey = process.env.LOCATIONIQ_API_KEY;
    originalFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
    fetchMock = jest.fn();
    Object.defineProperty(globalThis, 'fetch', {
      value: fetchMock,
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    if (originalFetch) {
      Object.defineProperty(globalThis, 'fetch', originalFetch);
    } else {
      Reflect.deleteProperty(globalThis, 'fetch');
    }

    if (originalApiKey === undefined) {
      delete process.env.LOCATIONIQ_API_KEY;
    } else {
      process.env.LOCATIONIQ_API_KEY = originalApiKey;
    }
  });

  function createService(apiKey: string): GeocodingService {
    process.env.LOCATIONIQ_API_KEY = apiKey;
    return new GeocodingService();
  }

  it('skips geocoding when the API key is missing', async () => {
    service = createService('');

    await expect(
      service.geocode('12 Admiralty Way', 'Lagos', 'Lagos', 'Nigeria'),
    ).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('geocodes an address into coordinates and a formatted address', async () => {
    service = createService('test-key');
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify([
          {
            lat: '6.4281',
            lon: '3.4219',
            display_name: 'Victoria Island, Lagos, Nigeria',
          },
        ]),
        { status: 200 },
      ),
    );

    const result = await service.geocode('12 Admiralty Way', 'Lagos', 'Lagos', 'Nigeria');

    expect(result).toEqual({
      latitude: 6.4281,
      longitude: 3.4219,
      formattedAddress: 'Victoria Island, Lagos, Nigeria',
    });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('https://us1.locationiq.com/v1/search'),
    );
  });

  it('returns null when LocationIQ rejects the request', async () => {
    service = createService('test-key');
    fetchMock.mockResolvedValue(new Response('Unauthorized', { status: 401 }));

    await expect(service.geocode('Lagos', '', '', 'Nigeria')).resolves.toBeNull();
  });

  it('autocompletes a location search into structured suggestions', async () => {
    service = createService('test-key');
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify([
          {
            place_id: '123',
            lat: '6.4300279',
            lon: '3.4259904',
            display_name: 'Victoria Island, Eti Osa, Lagos, Nigeria',
            address: {
              house_number: '12',
              road: 'Admiralty Way',
              city: 'Lagos',
              state: 'Lagos',
              country: 'Nigeria',
            },
          },
        ]),
        { status: 200 },
      ),
    );

    const results = await service.autocomplete('Victoria Island');

    expect(results).toEqual([
      {
        id: '123',
        label: 'Victoria Island, Eti Osa, Lagos, Nigeria',
        latitude: 6.4300279,
        longitude: 3.4259904,
        address: '12 Admiralty Way',
        city: 'Lagos',
        state: 'Lagos',
        country: 'Nigeria',
      },
    ]);
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('https://us1.locationiq.com/v1/autocomplete'),
    );
  });

  it('uses the place name as the street address when no road is returned', async () => {
    service = createService('test-key');
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify([
          {
            place_id: '456',
            lat: '6.4300279',
            lon: '3.4259904',
            display_name: 'Victoria Island, Eti Osa, Lagos, Nigeria',
            address: {
              name: 'Victoria Island',
              county: 'Eti Osa',
              state: 'Lagos',
              country: 'Nigeria',
            },
          },
        ]),
        { status: 200 },
      ),
    );

    const results = await service.autocomplete('Victoria Island');

    expect(results[0]?.address).toBe('Victoria Island');
    expect(results[0]?.city).toBe('');
    expect(results[0]?.state).toBe('Lagos');
    expect(results[0]?.country).toBe('Nigeria');
  });

  it('returns a static map image buffer', async () => {
    service = createService('test-key');
    const image = Uint8Array.from([137, 80, 78, 71]);
    fetchMock.mockResolvedValue(new Response(image, { status: 200 }));

    const result = await service.getStaticMap(6.4281, 3.4219);

    expect(result).toEqual(Buffer.from(image));
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('https://maps.locationiq.com/v3/staticmap'),
    );
  });
});
