// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { StampCabinetModal } from '../../src/client/components/StampCabinetModal';
import type { Footprint, Trail } from '../../src/shared/types';

describe('StampCabinetModal', () => {
  it('renders nothing when isOpen is false', () => {
    const { container } = render(
      <StampCabinetModal isOpen={false} onClose={() => {}} footprints={[]} trails={[]} />
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders all 5 badge items in retro stamp style', () => {
    render(<StampCabinetModal isOpen={true} onClose={() => {}} footprints={[]} trails={[]} />);
    expect(screen.getByText(/旅行手帳印章館/i)).toBeInTheDocument();
    expect(screen.getByText(/大地起點/i)).toBeInTheDocument();
    expect(screen.getByText(/環球飛躍/i)).toBeInTheDocument();
    expect(screen.getByText(/千哩長征/i)).toBeInTheDocument();
    expect(screen.getByText(/雲端客/i)).toBeInTheDocument();
    expect(screen.getByText(/環島騎士/i)).toBeInTheDocument();
  });

  it('displays unlocked badge badge when criteria are met', () => {
    const mockFootprints: Partial<Footprint>[] = [
      {
        id: 'fp-1',
        title: 'Start',
        countryCode: 'TW',
        coordinates: { lat: 25.0, lng: 121.5 },
        visitedAt: '2024-03-01T00:00:00Z',
      },
    ];

    render(
      <StampCabinetModal
        isOpen={true}
        onClose={() => {}}
        footprints={mockFootprints as Footprint[]}
        trails={[]}
      />
    );

    const matches = screen.getAllByText(/已解鎖/i);
    expect(matches.length).toBeGreaterThanOrEqual(2);
  });

  it('preserves lifetime footprints and fulfilled wishes in StampCabinetModal even when App filter is active', async () => {
    localStorage.clear();
    const { api } = await import('../../src/client/lib/api');
    const mockWeather = { conditionCode: 0, conditionText: '晴朗', tempC: 25, icon: '☀️' };
    const fpTw = await api.createFootprint({
      title: '台北101',
      coordinates: { lat: 25.0339, lng: 121.5645 },
      countryCode: 'TW',
      countryName: '台灣',
      cityName: '台北',
      visitedAt: '2024-05-10',
      weather: mockWeather,
    });
    await api.createFootprint({
      title: '艾菲爾鐵塔',
      coordinates: { lat: 48.8584, lng: 2.2945 },
      countryCode: 'FR',
      countryName: '法國',
      cityName: '巴黎',
      visitedAt: '2019-09-20',
      weather: mockWeather,
    });
    const wish = await api.createWish({
      title: '台北101觀景台',
      coordinates: { lat: 25.0339, lng: 121.5645 },
      countryCode: 'TW',
      countryName: '台灣',
      cityName: '台北',
      category: 'attraction',
    });
    await api.fulfillWish(wish.id, fpTw.id);

    if (!window.URL.createObjectURL) {
      window.URL.createObjectURL = () => 'blob:mock';
    }
    const { App } = await import('../../src/client/App');
    const { fireEvent, waitFor } = await import('@testing-library/react');
    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId('stat-countries')).toHaveTextContent('2');
    });

    // Apply year filter so map only shows 2024 (TW), hiding 2019 (FR)
    fireEvent.change(screen.getByLabelText('篩選年份'), { target: { value: '2024' } });
    await waitFor(() => {
      expect(screen.queryByText('艾菲爾鐵塔')).not.toBeInTheDocument();
    });

    // Open Stamp Cabinet
    fireEvent.click(screen.getByTestId('stamp-cabinet-btn'));

    // Both b-continents (環球飛躍) and b-wish-fulfilled (心願實現者) must still be unlocked!
    const continentsCard = screen.getByText('環球飛躍').closest('div[class*="rounded"]');
    expect(continentsCard?.textContent).toMatch(/已解鎖/);

    const wishCard = screen.getByText('心願實現者').closest('div[class*="rounded"]');
    expect(wishCard?.textContent).toMatch(/已解鎖/);
  });
});
