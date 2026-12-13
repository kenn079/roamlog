// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { PolaroidGalleryView } from '../../src/client/components/PolaroidGalleryView';
import { PolaroidModal } from '../../src/client/components/PolaroidModal';
import {
  POLAROID_CUSTOM_MAP_KEY,
  POLAROID_PREFS_UPDATED_AT_KEY,
  POLAROID_STYLES,
  POLAROID_STYLE_CATEGORIES,
  POLAROID_WALL_MODE_KEY,
  applyPolaroidPreferences,
  exportPolaroidPreferences,
} from '../../src/client/lib/polaroidStyles';
import { mergeBackupStores } from '../../src/client/lib/syncEngine';
import type { BackupPayload, Footprint } from '../../src/shared/types';

function makeFootprint(id: string, title: string): Footprint {
  return {
    id,
    title,
    coordinates: { lat: 35.68, lng: 139.76 },
    countryCode: 'JP',
    countryName: '日本',
    cityName: '東京',
    visitedAt: '2026-12-24',
    photos: [],
    note: '聖誕旅行回憶',
    rating: 5,
    weather: null,
    companions: [],
    tripId: null,
    tripDayId: null,
    extensions: {},
    createdAt: '2026-12-24T10:00:00Z',
  };
}

describe('Polaroid styles switcher & Christmas editions', () => {
  const footprints = [
    makeFootprint('fp-1', '札幌聖誕市集'),
    makeFootprint('fp-2', '白川鄉點燈夜'),
  ];

  beforeEach(() => {
    localStorage.removeItem(POLAROID_WALL_MODE_KEY);
    localStorage.removeItem(POLAROID_CUSTOM_MAP_KEY);
    localStorage.removeItem(POLAROID_PREFS_UPDATED_AT_KEY);
  });

  it('does not change card style before clicking the style button and opens detail normally', () => {
    const onSelect = vi.fn();
    render(<PolaroidGalleryView footprints={footprints} onSelectFootprint={onSelect} />);

    expect(screen.queryByTestId('polaroid-style-tray')).not.toBeInTheDocument();
    expect(screen.queryByTestId('polaroid-custom-banner')).not.toBeInTheDocument();

    const firstCard = screen.getByTestId('polaroid-wall-card-fp-1');
    expect(firstCard).toHaveAttribute('data-polaroid-style', 'classic');

    fireEvent.click(firstCard);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(footprints[0]);
    expect(screen.queryByTestId('polaroid-card-picker-fp-1')).not.toBeInTheDocument();
  });

  it('opens the style tray with Custom, Default, Christmas, Harry Potter, and Pokémon categories and reveals submenus on click', () => {
    render(<PolaroidGalleryView footprints={footprints} onSelectFootprint={vi.fn()} />);

    fireEvent.click(screen.getByTestId('polaroid-style-toggle'));
    const tray = screen.getByTestId('polaroid-style-tray');
    const topButtons = tray.querySelectorAll('button');
    expect(topButtons[0]).toHaveAttribute('data-testid', 'polaroid-style-option-custom');
    expect(topButtons[1]).toHaveAttribute('data-testid', 'polaroid-style-option-classic');
    expect(topButtons[2]).toHaveAttribute('data-testid', 'polaroid-style-category-christmas');
    expect(topButtons[3]).toHaveAttribute('data-testid', 'polaroid-style-category-harry-potter');
    expect(topButtons[4]).toHaveAttribute('data-testid', 'polaroid-style-category-pokemon');
    expect(topButtons.length).toBe(2 + POLAROID_STYLE_CATEGORIES.length);

    // Submenu items are hidden until a category is clicked
    expect(screen.queryByTestId('polaroid-style-option-xmas-sleigh')).not.toBeInTheDocument();
    expect(screen.queryByTestId('polaroid-style-option-hp-owl-post')).not.toBeInTheDocument();
    expect(screen.queryByTestId('polaroid-style-option-poke-ribbon')).not.toBeInTheDocument();

    // Open Christmas submenu and apply Starry Sleigh
    fireEvent.click(screen.getByTestId('polaroid-style-category-christmas'));
    expect(screen.getByTestId('polaroid-style-submenu-christmas')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('polaroid-style-option-xmas-sleigh'));

    expect(screen.getByTestId('polaroid-wall-card-fp-1')).toHaveAttribute(
      'data-polaroid-style',
      'xmas-sleigh'
    );
    expect(screen.getByTestId('polaroid-wall-card-fp-2')).toHaveAttribute(
      'data-polaroid-style',
      'xmas-sleigh'
    );
    expect(localStorage.getItem(POLAROID_WALL_MODE_KEY)).toBe('xmas-sleigh');

    // Switch to Harry Potter submenu and apply Hogwarts Express Ticket
    fireEvent.click(screen.getByTestId('polaroid-style-category-harry-potter'));
    expect(screen.getByTestId('polaroid-style-submenu-harry-potter')).toBeInTheDocument();
    expect(screen.queryByTestId('polaroid-style-submenu-christmas')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('polaroid-style-option-hp-express'));

    expect(screen.getByTestId('polaroid-wall-card-fp-1')).toHaveAttribute(
      'data-polaroid-style',
      'hp-express'
    );
    expect(screen.getAllByTestId('polaroid-chin-art-hp-express')).toHaveLength(2);
    expect(localStorage.getItem(POLAROID_WALL_MODE_KEY)).toBe('hp-express');

    // Switch to Pokémon submenu and apply Ribbon Edition
    fireEvent.click(screen.getByTestId('polaroid-style-category-pokemon'));
    expect(screen.getByTestId('polaroid-style-submenu-pokemon')).toBeInTheDocument();
    expect(screen.queryByTestId('polaroid-style-submenu-harry-potter')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('polaroid-style-option-poke-ribbon'));

    expect(screen.getByTestId('polaroid-wall-card-fp-1')).toHaveAttribute(
      'data-polaroid-style',
      'poke-ribbon'
    );
    expect(screen.getAllByTestId('polaroid-frame-overlay-poke-ribbon')).toHaveLength(2);
    expect(screen.getAllByTestId('polaroid-chin-art-poke-ribbon')).toHaveLength(2);
    expect(localStorage.getItem(POLAROID_WALL_MODE_KEY)).toBe('poke-ribbon');
  });

  it('allows per-card categorized style switching in Custom mode, and restores normal click after Done', () => {
    const onSelect = vi.fn();
    render(<PolaroidGalleryView footprints={footprints} onSelectFootprint={onSelect} />);

    // Open style bar -> enter Custom mode
    fireEvent.click(screen.getByTestId('polaroid-style-toggle'));
    fireEvent.click(screen.getByTestId('polaroid-style-option-custom'));

    expect(screen.queryByTestId('polaroid-style-tray')).not.toBeInTheDocument();
    expect(screen.getByTestId('polaroid-custom-banner')).toBeInTheDocument();

    // Clicking card 1 in custom mode opens categorized picker instead of selecting footprint
    fireEvent.click(screen.getByTestId('polaroid-wall-card-fp-1'));
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.getByTestId('polaroid-card-picker-fp-1')).toBeInTheDocument();

    // Expand Christmas submenu on card 1 and pick Santa Hat
    fireEvent.click(screen.getByTestId('polaroid-card-picker-category-fp-1-christmas'));
    fireEvent.click(screen.getByTestId('polaroid-card-picker-option-fp-1-xmas-hat'));
    expect(screen.getByTestId('polaroid-wall-card-fp-1')).toHaveAttribute(
      'data-polaroid-style',
      'xmas-hat'
    );
    expect(screen.getByTestId('polaroid-wall-card-fp-2')).toHaveAttribute(
      'data-polaroid-style',
      'classic'
    );

    // Expand Pokémon submenu on card 2 and pick Moon Ball Collector
    fireEvent.click(screen.getByTestId('polaroid-wall-card-fp-2'));
    fireEvent.click(screen.getByTestId('polaroid-card-picker-category-fp-2-pokemon'));
    fireEvent.click(screen.getByTestId('polaroid-card-picker-option-fp-2-poke-moon'));
    expect(screen.getByTestId('polaroid-wall-card-fp-2')).toHaveAttribute(
      'data-polaroid-style',
      'poke-moon'
    );

    // Exit Custom editing mode
    fireEvent.click(screen.getByTestId('polaroid-custom-done'));
    expect(screen.queryByTestId('polaroid-custom-banner')).not.toBeInTheDocument();

    // Custom styles persist, and clicking card 1 now opens detail view normally
    expect(screen.getByTestId('polaroid-wall-card-fp-1')).toHaveAttribute(
      'data-polaroid-style',
      'xmas-hat'
    );
    fireEvent.click(screen.getByTestId('polaroid-wall-card-fp-1'));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(footprints[0]);
  });

  it('syncs the active Polaroid style and artwork into PolaroidModal for Christmas, Harry Potter, and Pokémon styles', () => {
    localStorage.setItem(POLAROID_WALL_MODE_KEY, 'custom');
    localStorage.setItem(
      POLAROID_CUSTOM_MAP_KEY,
      JSON.stringify({ 'fp-1': 'poke-instax', 'fp-2': 'hp-marauder' })
    );

    const { unmount } = render(
      <PolaroidModal
        footprint={footprints[0]}
        onClose={vi.fn()}
        onDelete={vi.fn()}
      />
    );

    expect(screen.getByTestId('polaroid-modal-card')).toHaveAttribute(
      'data-polaroid-style',
      'poke-instax'
    );
    expect(screen.getByTestId('polaroid-frame-overlay-poke-instax')).toBeInTheDocument();
    expect(screen.getByTestId('polaroid-chin-art-poke-instax')).toBeInTheDocument();
    unmount();

    render(
      <PolaroidModal
        footprint={footprints[1]}
        onClose={vi.fn()}
        onDelete={vi.fn()}
      />
    );

    expect(screen.getByTestId('polaroid-modal-card')).toHaveAttribute(
      'data-polaroid-style',
      'hp-marauder'
    );
    expect(screen.getByTestId('polaroid-frame-overlay-hp-marauder')).toBeInTheDocument();
    expect(screen.getByTestId('polaroid-chin-art-hp-marauder')).toBeInTheDocument();
  });

  it('merges polaroidPreferences across devices including Harry Potter and Pokémon styles cleanly', () => {
    expect(POLAROID_STYLES.filter((s) => s.category === 'harry-potter').map((s) => s.id)).toEqual([
      'hp-owl-post',
      'hp-marauder',
      'hp-express',
    ]);
    expect(POLAROID_STYLES.filter((s) => s.category === 'pokemon').map((s) => s.id)).toEqual([
      'poke-ribbon',
      'poke-instax',
      'poke-moon',
    ]);

    const basePayload: BackupPayload = {
      version: 1,
      exportedAt: '2026-12-12T10:00:00Z',
      companions: [],
      footprints: [],
      trips: [],
      wishes: [],
      trails: [],
    };

    const local: BackupPayload = {
      ...basePayload,
      polaroidPreferences: {
        wallMode: 'xmas-snow',
        customStyles: { 'fp-1': 'hp-owl-post' },
        updatedAt: '2026-12-12T10:00:00Z',
      },
    };
    const remote: BackupPayload = {
      ...basePayload,
      polaroidPreferences: {
        wallMode: 'custom',
        customStyles: { 'fp-2': 'poke-moon' },
        updatedAt: '2026-12-12T12:00:00Z',
      },
    };

    const { merged, localChanged, remoteChanged } = mergeBackupStores(local, remote);
    expect(localChanged).toBe(true);
    expect(remoteChanged).toBe(true);
    expect(merged.polaroidPreferences).toEqual({
      wallMode: 'custom',
      customStyles: { 'fp-1': 'hp-owl-post', 'fp-2': 'poke-moon' },
      updatedAt: '2026-12-12T12:00:00Z',
    });

    applyPolaroidPreferences(merged.polaroidPreferences);
    expect(exportPolaroidPreferences()).toEqual(merged.polaroidPreferences);
  });
});
