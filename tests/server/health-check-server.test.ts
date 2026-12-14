import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { TravelRepository } from '../../src/server/repository';
import { EnrichmentService } from '../../src/server/enrichment';
import { createApp } from '../../src/server/app';

describe('Phase 1 Health Check: Express & SQLite Server Safety', () => {
  let tmpDir: string;
  let repo: TravelRepository;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'roamlog-hc-'));
    repo = new TravelRepository(path.join(tmpDir, 'travel.db'));
    const enrichment = new EnrichmentService(async () => new Response('{}', { status: 200 }));
    app = createApp(repo, enrichment, path.join(tmpDir, 'uploads'));
  });

  afterEach(() => {
    repo.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('inlines /uploads/* photo files as base64 data URLs during /api/backup/export so cross-device sync never breaks images', async () => {
    const sampleDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const uploadRes = await request(app).post('/api/photos').send({ dataUrl: sampleDataUrl, caption: 'test' });
    expect(uploadRes.status).toBe(201);
    expect(uploadRes.body.url).toMatch(/^\/uploads\/.+\.png$/);

    await request(app).post('/api/footprints').send({
      title: '東京鐵塔',
      coordinates: { lat: 35.6586, lng: 139.7454 },
      visitedAt: '2026-05-10',
      photos: [uploadRes.body],
      autoEnrich: false,
    });

    const exportRes = await request(app).get('/api/backup/export');
    expect(exportRes.status).toBe(200);
    expect(exportRes.body.footprints[0].photos[0].url).toMatch(/^data:image\/png;base64,/);
  });

  it('rejects empty {} payload on /api/backup/import with 400 instead of wiping the database', async () => {
    repo.createFootprint({
      title: '保留足跡',
      coordinates: { lat: 25.03, lng: 121.56 },
      visitedAt: '2026-05-10',
    });

    const badImport = await request(app).post('/api/backup/import').send({});
    expect(badImport.status).toBe(400);
    expect(repo.listFootprints()).toHaveLength(1);
  });

  it('supports DELETE /api/trip-items/:id?keepFootprint=1 to remove stop while preserving Polaroid footprint', async () => {
    const trip = repo.createTrip({ title: '關西行', startDate: '2026-05-10', dayCount: 2 });
    const dayId = trip.days[0].id;
    const live = repo.addLiveTripCheckIn(dayId, {
      title: '嵐山竹林',
      coordinates: { lat: 35.017, lng: 135.671 },
      visitedAt: '2026-05-10',
    });

    const delRes = await request(app).delete(`/api/trip-items/${live.tripItem.id}?keepFootprint=1`);
    expect(delRes.status).toBe(200);

    const fp = repo.getFootprint(live.footprint.id);
    expect(fp).not.toBeNull();
    expect(fp?.tripId).toBeNull();
    expect(fp?.tripDayId).toBeNull();
  });
});
