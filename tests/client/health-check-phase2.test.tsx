// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { PolaroidModal } from '../../src/client/components/PolaroidModal';
import { CheckInModal } from '../../src/client/components/CheckInModal';
import { WishCardModal } from '../../src/client/components/WishCardModal';
import { parseGeoJSONTracks, parseGPXString, parseKMLString } from '../../src/client/lib/trailParser';
import { api } from '../../src/client/lib/api';
import { resetLocalStoreCache, writeLocalStore } from '../../src/client/lib/localStore';
import type { Footprint, Wish } from '../../src/shared/types';

function makeFp(overrides: Partial<Footprint> = {}): Footprint {
  return {
    id: 'fp-p2',
    title: '鐮倉',
    coordinates: { lat: 35.306, lng: 139.502 },
    countryCode: 'JP',
    countryName: '日本',
    cityName: '鎌倉',
    visitedAt: '2026-12-14',
    photos: [],
    note: '',
    rating: 5,
    weather: null,
    companions: [],
    tripId: null,
    tripDayId: null,
    extensions: {},
    createdAt: '2026-12-14T08:00:00Z',
    ...overrides,
  };
}

describe('Phase 2 Health Check: UX Polish & P1 Bug Regressions', () => {
  const OriginalPointerEvent = globalThis.PointerEvent;

  beforeEach(async () => {
    localStorage.clear();
    resetLocalStoreCache();
    vi.restoreAllMocks();
    if (typeof globalThis.PointerEvent === 'undefined') {
      (globalThis as any).PointerEvent = MouseEvent;
    }
  });

  afterEach(() => {
    if (OriginalPointerEvent === undefined) {
      delete (globalThis as any).PointerEvent;
    } else {
      globalThis.PointerEvent = OriginalPointerEvent;
    }
  });

  it('plays ambient audio when clicking the audio pill directly and allows Undoing Clear on PolaroidBackFace', () => {
    const playSpy = vi.fn().mockResolvedValue(undefined);
    const pauseSpy = vi.fn();
    vi.spyOn(globalThis, 'Audio').mockImplementation(() => ({ play: playSpy, pause: pauseSpy, currentTime: 0 } as any));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      clearRect: vi.fn(), save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(),
      moveTo: vi.fn(), lineTo: vi.fn(), quadraticCurveTo: vi.fn(), stroke: vi.fn(),
    } as any);

    const onUpdate = vi.fn();
    const fp = makeFp({
      extensions: {
        polaroidBack: {
          strokes: [{ color: '#262320', widthRatio: 0.014, path: 'M0.1000,0.1000 L0.4000,0.4000' }],
          ambientAudio: {
            dataUrl: 'data:audio/webm;base64,CQgH',
            mimeType: 'audio/webm',
            durationSec: 3.2,
            recordedAt: '2026-12-14T09:00:00Z',
          },
          updatedAt: '2026-12-14T09:00:00Z',
        },
      },
    });

    render(<PolaroidModal footprint={fp} onClose={() => {}} onDelete={() => {}} onUpdate={onUpdate} />);
    fireEvent.click(screen.getByRole('button', { name: '翻到背面' }));

    // Clicking the audio pill directly plays audio!
    fireEvent.click(screen.getByTestId('ambient-audio-badge'));
    expect(playSpy).toHaveBeenCalledTimes(1);

    // Uncap marker, click Clear, then click Undo -> restores cleared stroke!
    fireEvent.click(screen.getByRole('button', { name: '拔開馬克筆' }));
    fireEvent.click(screen.getByRole('button', { name: '清空筆跡' }));
    const undoBtn = screen.getByRole('button', { name: '復原上一筆' });
    expect(undoBtn).not.toBeDisabled();
    fireEvent.click(undoBtn);
    fireEvent.click(screen.getByRole('button', { name: '蓋上筆蓋' }));

    const lastCall = onUpdate.mock.calls[onUpdate.mock.calls.length - 1];
    expect(lastCall[1].extensions.polaroidBack.strokes).toHaveLength(1);
  });

  it('parses GeoJSON MultiLineString (ignoring NaN coords), multi-segment GPX with reversed attributes/self-closing tags, and KML tracks', () => {
    const multiGeo = {
      type: 'Feature',
      properties: { name: '環島雙段' },
      geometry: {
        type: 'MultiLineString',
        coordinates: [
          [[121.5, 25.0], [NaN, 25.1], [121.6, 25.1]],
          [[120.2, 22.6], [120.3, 22.7]],
        ],
      },
    };
    const geoTrails = parseGeoJSONTracks(multiGeo);
    expect(geoTrails).toHaveLength(2);
    expect(geoTrails[0].points).toHaveLength(2);
    expect(Number.isFinite(geoTrails[0].distanceKm)).toBe(true);

    const gpx = `
      <gpx><trk><name>玉山二段</name>
        <trkseg>
          <trkpt lon="120.95" lat="23.47"><ele>3900</ele></trkpt>
          <trkpt lon="120.96" lat="23.48" />
        </trkseg>
        <trkseg>
          <trkpt lat="25.03" lon="121.56" />
          <trkpt lat="25.04" lon="121.57" />
        </trkseg>
      </trk></gpx>
    `;
    const gpxTrails = parseGPXString(gpx);
    expect(gpxTrails).toHaveLength(2);
    expect(gpxTrails[0].points[0].elevation).toBe(3900);

    const kml = `
      <kml><Document><Placemark><name>富士步道</name>
        <LineString><coordinates>138.72,35.36,3700 138.73,35.37,3776</coordinates></LineString>
      </Placemark></Document></kml>
    `;
    const kmlTrails = parseKMLString(kml);
    expect(kmlTrails).toHaveLength(1);
    expect(kmlTrails[0].title).toBe('富士步道');
    expect(kmlTrails[0].points).toHaveLength(2);
    expect(kmlTrails[0].points[1].elevation).toBe(3776);
  });

  it('recalculates TripDay.date for all days when updateTrip changes startDate', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('static mode'));
    await writeLocalStore({
      companions: [],
      footprints: [],
      wishes: [],
      trips: [
        {
          id: 't-date',
          title: '北海道',
          coverPhoto: null,
          startDate: '2026-10-01',
          endDate: '2026-10-02',
          status: 'planning',
          companions: [],
          summaryNote: '',
          days: [
            { id: 'd1', tripId: 't-date', dayNumber: 1, date: '2026-10-01', title: 'Day 1', items: [] },
            { id: 'd2', tripId: 't-date', dayNumber: 2, date: '2026-10-02', title: 'Day 2', items: [] },
          ],
          extensions: {},
          createdAt: '2026-09-01T00:00:00Z',
        },
      ],
    });

    const updated = await api.updateTrip('t-date', { startDate: '2026-11-10' });
    expect(updated.days[0].date).toBe('2026-11-10');
    expect(updated.days[1].date).toBe('2026-11-11');
  });

  it('adds companion on Enter inside CheckInModal without submitting form, and ignores stale slow api.enrich responses', async () => {
    let resolveSlowEnrich!: (v: any) => void;
    const slowEnrich = new Promise((r) => { resolveSlowEnrich = r; });
    const enrichSpy = vi.spyOn(api, 'enrich')
      .mockReturnValueOnce(slowEnrich as any)
      .mockResolvedValueOnce({
        weather: { conditionCode: 0, conditionText: '晴朗', tempC: 20, icon: '☀️' },
        geo: { countryCode: 'JP', countryName: '日本', cityName: '京都', displayName: '京都' },
      });
    vi.spyOn(api, 'searchPlaces').mockResolvedValue([
      {
        title: '清水寺',
        displayName: '京都清水寺',
        coordinates: { lat: 34.9949, lng: 135.785 },
        countryCode: 'JP',
        countryName: '日本',
        cityName: '京都',
      },
    ]);
    const createCompSpy = vi.spyOn(api, 'createCompanion').mockResolvedValue({ id: 'c-new', name: '小明' });
    const onCreated = vi.fn();

    render(
      <CheckInModal
        companions={[]}
        trips={[]}
        initialCoordinates={{ lat: 25.03, lng: 121.56 }}
        onCreated={onCreated}
        onCompanionCreated={vi.fn()}
        onClose={vi.fn()}
      />
    );

    // Search and select Kyoto while initial Taipei enrich is still pending
    fireEvent.change(screen.getByPlaceholderText(/搜尋地標/), { target: { value: '清水寺' } });
    fireEvent.click(screen.getByRole('button', { name: /搜尋/ }));
    fireEvent.click(await screen.findByText('清水寺'));

    // Now resolve the stale first Taipei enrich -> MUST NOT overwrite Kyoto!
    await act(async () => {
      resolveSlowEnrich({
        weather: { conditionCode: 3, conditionText: '陰天', tempC: 28, icon: '☁️' },
        geo: { countryCode: 'TW', countryName: '台灣', cityName: '台北', displayName: '台北' },
      });
      await slowEnrich;
    });
    expect(enrichSpy).toHaveBeenCalledTimes(2);
    expect(screen.getByText(/晴朗/)).toBeInTheDocument();

    // Press Enter in companion input -> adds companion, does NOT submit check-in form
    const compInput = screen.getByPlaceholderText(/新增旅伴/);
    fireEvent.change(compInput, { target: { value: '小明' } });
    fireEvent.keyDown(compInput, { key: 'Enter' });
    await waitFor(() => expect(createCompSpy).toHaveBeenCalledWith('小明'));
    expect(onCreated).not.toHaveBeenCalled();
  });

  it('does not close WishCardModal when pointer drag starts inside card and releases on backdrop', () => {
    const onClose = vi.fn();
    const wish: Wish = {
      id: 'w-drag',
      title: '函館夜景',
      coordinates: { lat: 41.76, lng: 140.7 },
      countryCode: 'JP',
      countryName: '日本',
      cityName: '函館',
      category: 'attraction',
      note: '冬天看雪',
      fulfilledFootprintId: null,
      extensions: {},
      createdAt: '2026-01-01T00:00:00Z',
    };
    const { container } = render(
      <WishCardModal wish={wish} onClose={onClose} onDelete={vi.fn()} onFulfill={vi.fn()} onUpdate={vi.fn()} />
    );

    const backdrop = container.firstElementChild as HTMLElement;
    const cardTitle = screen.getByText('函館夜景');
    fireEvent.pointerDown(cardTitle);
    fireEvent.click(backdrop);
    expect(onClose).not.toHaveBeenCalled();
  });
});
