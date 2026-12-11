// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { TimelineImportModal } from '../../src/client/components/TimelineImportModal';

describe('TimelineImportModal', () => {
  it('renders nothing when isOpen is false', () => {
    const { container } = render(
      <TimelineImportModal isOpen={false} onClose={() => {}} onImportSuccess={() => {}} />
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders dropzone with format hints when open', () => {
    render(<TimelineImportModal isOpen={true} onClose={() => {}} onImportSuccess={() => {}} />);
    expect(screen.getByText(/匯入時間軸與軌跡/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Records\.json/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/點擊選取或拖曳檔案至此/i)).toBeInTheDocument();
  });

  it('parses dropped Google Timeline JSON file and triggers onImportSuccess', async () => {
    const mockOnImportSuccess = vi.fn();
    const mockOnClose = vi.fn();

    render(
      <TimelineImportModal
        isOpen={true}
        onClose={mockOnClose}
        onImportSuccess={mockOnImportSuccess}
      />
    );

    const jsonContent = JSON.stringify({
      locations: [
        { latitudeE7: 250339640, longitudeE7: 1215644680, timestamp: '2024-03-01T08:00:00Z' },
        { latitudeE7: 250350000, longitudeE7: 1215650000, timestamp: '2024-03-01T08:10:00Z' },
      ],
    });

    const file = new File([jsonContent], 'Records.json', { type: 'application/json' });
    const dropzone = screen.getByTestId('timeline-dropzone');

    fireEvent.drop(dropzone, {
      dataTransfer: {
        files: [file],
      },
    });

    await waitFor(() => {
      expect(mockOnImportSuccess).toHaveBeenCalled();
    });
  });

  it('parses dropped on-device Timeline.json and triggers onImportSuccess', async () => {
    const mockOnImportSuccess = vi.fn();
    const mockOnClose = vi.fn();

    render(
      <TimelineImportModal
        isOpen={true}
        onClose={mockOnClose}
        onImportSuccess={mockOnImportSuccess}
      />
    );

    const jsonContent = JSON.stringify({
      semanticSegments: [
        {
          startTime: '2024-04-01T08:00:00Z',
          endTime: '2024-04-01T08:30:00Z',
          timelinePath: [
            { point: '25.03396°, 121.56447°', time: '2024-04-01T08:00:00Z' },
            { point: '25.03500°, 121.56600°', time: '2024-04-01T08:30:00Z' },
          ],
        },
      ],
    });

    const file = new File([jsonContent], 'Timeline.json', { type: 'application/json' });
    const dropzone = screen.getByTestId('timeline-dropzone');

    fireEvent.drop(dropzone, {
      dataTransfer: {
        files: [file],
      },
    });

    await waitFor(() => {
      expect(mockOnImportSuccess).toHaveBeenCalled();
    });
  });

  it('displays existing imported trails and supports deleting an individual trail', () => {
    const onDeleteTrail = vi.fn();
    render(
      <TimelineImportModal
        isOpen={true}
        onClose={() => {}}
        onImportSuccess={() => {}}
        trails={[
          {
            id: 'trail-1',
            title: '環島東海岸段',
            points: [
              { lat: 23.97, lng: 121.6 },
              { lat: 22.75, lng: 121.15 },
            ],
            distanceKm: 168.4,
            source: 'gpx',
            createdAt: '2026-10-01T00:00:00Z',
          },
        ]}
        onDeleteTrail={onDeleteTrail}
      />
    );

    expect(screen.getByText('環島東海岸段')).toBeInTheDocument();
    expect(screen.getAllByText(/168\.4\s*km/i).length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole('button', { name: /刪除軌跡 環島東海岸段/i }));
    expect(onDeleteTrail).toHaveBeenCalledWith('trail-1');
  });

  it('resets clear-all confirmation state when modal closes and reopens', () => {
    const sampleTrails = [
      {
        id: 'trail-1',
        title: '玉山主峰軌跡',
        points: [
          { lat: 23.47, lng: 120.95 },
          { lat: 23.48, lng: 120.96 },
        ],
        distanceKm: 10.9,
        source: 'gpx' as const,
        createdAt: '2026-10-01T00:00:00Z',
      },
    ];

    const { rerender } = render(
      <TimelineImportModal
        isOpen={true}
        onClose={() => {}}
        onImportSuccess={() => {}}
        trails={sampleTrails}
        onClearTrails={() => {}}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /清空全部軌跡/i }));
    expect(screen.getByRole('button', { name: /確定清空/i })).toBeInTheDocument();

    rerender(
      <TimelineImportModal
        isOpen={false}
        onClose={() => {}}
        onImportSuccess={() => {}}
        trails={sampleTrails}
        onClearTrails={() => {}}
      />
    );
    rerender(
      <TimelineImportModal
        isOpen={true}
        onClose={() => {}}
        onImportSuccess={() => {}}
        trails={sampleTrails}
        onClearTrails={() => {}}
      />
    );

    expect(screen.queryByRole('button', { name: /確定清空/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /清空全部軌跡/i })).toBeInTheDocument();
  });
});
