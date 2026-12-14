import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { TravelRepository } from './repository';
import type { EnrichmentService } from './enrichment';
import type { CreateFootprintInput, CreateWishInput, PhotoItem, Wish } from '../shared/types';

export function createApp(
  repo: TravelRepository,
  enrichment: EnrichmentService,
  uploadsDir: string = path.resolve(process.cwd(), 'uploads')
): express.Express {
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }

  const app = express();
  app.use(
    cors({
      origin: (origin, cb) => {
        if (
          !origin ||
          /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(origin)
        ) {
          cb(null, true);
        } else {
          cb(new Error('CORS origin not allowed'));
        }
      },
    })
  );
  app.use(express.json({ limit: '50mb' }));
  app.use('/uploads', express.static(uploadsDir));

  async function enrichVisitInput<T extends Partial<CreateFootprintInput>>(input: T): Promise<T> {
    const clone = { ...input };
    if (clone.coordinates && clone.visitedAt && !clone.weather) {
      const weather = await enrichment.fetchWeatherForVisit(clone.coordinates, clone.visitedAt);
      if (weather) {
        clone.weather = weather;
      }
    }
    if (clone.coordinates && (!clone.countryCode || !clone.cityName)) {
      const geo = await enrichment.reverseGeocode(clone.coordinates);
      if (geo) {
        if (!clone.countryCode) clone.countryCode = geo.countryCode;
        if (!clone.countryName) clone.countryName = geo.countryName;
        if (!clone.cityName) clone.cityName = geo.cityName;
      }
    }
    return clone;
  }

  async function enrichWishInput<T extends Partial<CreateWishInput>>(input: T): Promise<T> {
    const clone = { ...input };
    if (clone.coordinates && (!clone.countryCode || !clone.cityName)) {
      const geo = await enrichment.reverseGeocode(clone.coordinates);
      if (geo) {
        if (!clone.countryCode) clone.countryCode = geo.countryCode;
        if (!clone.countryName) clone.countryName = geo.countryName;
        if (!clone.cityName) clone.cityName = geo.cityName;
      }
    }
    return clone;
  }

  app.get('/api/stats', (_req, res) => {
    res.json(repo.getStats());
  });

  app.get('/api/companions', (_req, res) => {
    res.json(repo.listCompanions());
  });

  app.post('/api/companions', (req, res) => {
    const { name, avatarColor } = req.body ?? {};
    if (!name || typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ error: 'Name is required' });
      return;
    }
    const companion = repo.createCompanion(name, avatarColor);
    res.status(201).json(companion);
  });

  app.get('/api/footprints', (req, res) => {
    const { year, countryCode, companionId, tripId } = req.query;
    const list = repo.listFootprints({
      year: year ? String(year) : undefined,
      countryCode: countryCode ? String(countryCode) : undefined,
      companionId: companionId ? String(companionId) : undefined,
      tripId: tripId ? String(tripId) : undefined,
    });
    res.json(list);
  });

  app.post('/api/footprints', async (req, res) => {
    try {
      const body = req.body ?? {};
      if (!body.title || !body.coordinates || !body.visitedAt) {
        res.status(400).json({ error: 'title, coordinates, and visitedAt are required' });
        return;
      }
      const enriched =
        body.autoEnrich === false ? body : await enrichVisitInput(body as CreateFootprintInput);
      const created = repo.createFootprint(enriched as CreateFootprintInput);
      res.status(201).json(created);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.patch('/api/footprints/:id', (req, res) => {
    const updated = repo.updateFootprint(req.params.id, req.body ?? {});
    if (!updated) {
      res.status(404).json({ error: 'Footprint not found' });
      return;
    }
    res.json(updated);
  });

  app.delete('/api/footprints/:id', (req, res) => {
    const ok = repo.deleteFootprint(req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Footprint not found' });
      return;
    }
    res.json({ ok: true });
  });

  app.get('/api/trips', (_req, res) => {
    res.json(repo.listTrips());
  });

  app.get('/api/trips/:id', (req, res) => {
    const trip = repo.getTrip(req.params.id);
    if (!trip) {
      res.status(404).json({ error: 'Trip not found' });
      return;
    }
    res.json(trip);
  });

  app.post('/api/trips', (req, res) => {
    const body = req.body ?? {};
    if (!body.title) {
      res.status(400).json({ error: 'Trip title is required' });
      return;
    }
    const created = repo.createTrip(body);
    res.status(201).json(created);
  });

  app.patch('/api/trips/:id', (req, res) => {
    const updated = repo.updateTrip(req.params.id, req.body ?? {});
    if (!updated) {
      res.status(404).json({ error: 'Trip not found' });
      return;
    }
    res.json(updated);
  });

  app.delete('/api/trips/:id', (req, res) => {
    const ok = repo.deleteTrip(req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Trip not found' });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/trips/:tripId/days', (req, res) => {
    try {
      const day = repo.addTripDay(req.params.tripId, req.body ?? {});
      res.status(201).json(day);
    } catch (err) {
      res.status(404).json({ error: (err as Error).message });
    }
  });

  app.post('/api/trip-days/:dayId/items', (req, res) => {
    try {
      const item = repo.addTripItem(req.params.dayId, req.body ?? {});
      res.status(201).json(item);
    } catch (err) {
      res.status(404).json({ error: (err as Error).message });
    }
  });

  app.put('/api/trip-days/:dayId/reorder', (req, res) => {
    const { orderedItemIds } = req.body ?? {};
    if (!Array.isArray(orderedItemIds)) {
      res.status(400).json({ error: 'orderedItemIds array is required' });
      return;
    }
    const items = repo.reorderTripItems(req.params.dayId, orderedItemIds);
    res.json(items);
  });

  app.post('/api/trip-items/:itemId/checkin', async (req, res) => {
    try {
      const enriched = await enrichVisitInput(req.body ?? {});
      const result = repo.checkInTripItem(req.params.itemId, enriched as any);
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/trip-days/:dayId/live-checkin', async (req, res) => {
    try {
      const enriched = await enrichVisitInput(req.body ?? {});
      const result = repo.addLiveTripCheckIn(req.params.dayId, enriched as any);
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/trip-items/:itemId', (req, res) => {
    const keepFootprint =
      req.query.keepFootprint === '1' || req.query.keepFootprint === 'true';
    const ok = repo.deleteTripItem(req.params.itemId, { keepFootprint });
    if (!ok) {
      res.status(404).json({ error: 'TripItem not found' });
      return;
    }
    res.json({ ok: true });
  });

  app.get('/api/wishes', (req, res) => {
    const includeFulfilled = req.query.includeFulfilled === 'true';
    res.json(repo.listWishes(includeFulfilled));
  });

  app.get('/api/wishes/stats', (_req, res) => {
    res.json(repo.getWishStats());
  });

  app.post('/api/wishes', async (req, res) => {
    try {
      const body = req.body ?? {};
      if (!body.title || !body.coordinates) {
        res.status(400).json({ error: 'title and coordinates are required' });
        return;
      }
      const enriched =
        body.autoEnrich === false ? body : await enrichWishInput(body as CreateWishInput);
      const created = repo.createWish(enriched as CreateWishInput);
      res.status(201).json(created);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.patch('/api/wishes/:id', (req, res) => {
    const updated = repo.updateWish(req.params.id, req.body ?? {});
    if (!updated) {
      res.status(404).json({ error: 'Wish not found' });
      return;
    }
    res.json(updated);
  });

  app.delete('/api/wishes/:id', (req, res) => {
    const ok = repo.deleteWish(req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Wish not found' });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/wishes/:id/fulfill', (req, res) => {
    const { footprintId } = req.body ?? {};
    if (!footprintId) {
      res.status(400).json({ error: 'footprintId is required' });
      return;
    }
    const updated = repo.fulfillWish(req.params.id, footprintId);
    if (!updated) {
      res.status(404).json({ error: 'Wish not found' });
      return;
    }
    res.json(updated);
  });

  app.post('/api/enrich', async (req, res) => {
    const { coordinates, visitedAt } = req.body ?? {};
    if (!coordinates || typeof coordinates.lat !== 'number' || typeof coordinates.lng !== 'number') {
      res.status(400).json({ error: 'Valid coordinates are required' });
      return;
    }
    const [weather, geo] = await Promise.all([
      visitedAt ? enrichment.fetchWeatherForVisit(coordinates, visitedAt) : Promise.resolve(null),
      enrichment.reverseGeocode(coordinates),
    ]);
    res.json({ weather, geo });
  });

  app.get('/api/places/search', async (req, res) => {
    const q = String(req.query.q || '');
    const results = await enrichment.searchPlaces(q);
    res.json(results);
  });

  app.get('/api/city-boundary', async (req, res) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    const name = String(req.query.name || '').trim();
    const countryCode = String(req.query.countryCode || '').trim();
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      res.status(400).json({ error: 'Valid lat and lng are required' });
      return;
    }
    const result = await enrichment.fetchCityBoundary({ lat, lng }, name, countryCode);
    res.json(result);
  });

  const SAFE_IMAGE_MIME_TO_EXT: Record<string, string> = {
    jpeg: 'jpg',
    jpg: 'jpg',
    png: 'png',
    webp: 'webp',
    gif: 'gif',
    avif: 'avif',
    heic: 'heic',
    heif: 'heif',
  };

  app.post('/api/photos', (req, res) => {
    const { dataUrl, caption, takenAt } = req.body ?? {};
    if (!dataUrl || typeof dataUrl !== 'string') {
      res.status(400).json({ error: 'dataUrl is required' });
      return;
    }

    if (/^data:/i.test(dataUrl)) {
      const match = /^data:image\/([a-z0-9+.-]+);base64,([a-z0-9+/=\s]+)$/i.exec(dataUrl);
      if (!match) {
        res.status(400).json({ error: 'Invalid image data URL' });
        return;
      }
      const subtype = match[1].toLowerCase();
      const ext = Object.hasOwn(SAFE_IMAGE_MIME_TO_EXT, subtype)
        ? SAFE_IMAGE_MIME_TO_EXT[subtype]
        : undefined;
      if (!ext) {
        res.status(400).json({ error: `Unsupported image format: ${subtype}` });
        return;
      }
      const buf = Buffer.from(match[2], 'base64');
      if (buf.length === 0) {
        res.status(400).json({ error: 'Empty image payload' });
        return;
      }
      const id = randomUUID();
      const fileName = `${id}.${ext}`;
      const filePath = path.join(uploadsDir, fileName);
      fs.writeFileSync(filePath, buf);
      const photo: PhotoItem = {
        id,
        url: `/uploads/${fileName}`,
        caption,
        takenAt,
      };
      res.status(201).json(photo);
      return;
    }

    if (!/^(\/uploads\/|https?:\/\/)/i.test(dataUrl)) {
      res.status(400).json({ error: 'Invalid photo URL protocol' });
      return;
    }

    const photo: PhotoItem = {
      id: randomUUID(),
      url: dataUrl,
      caption,
      takenAt,
    };
    res.status(201).json(photo);
  });

  const EXT_TO_MIME: Record<string, string> = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    gif: 'image/gif',
    avif: 'image/avif',
    heic: 'image/heic',
    heif: 'image/heif',
  };

  function inlineUploadUrl(url: string): string {
    if (!url || !url.startsWith('/uploads/')) return url;
    const baseName = path.basename(url);
    const fullPath = path.join(uploadsDir, baseName);
    if (!fs.existsSync(fullPath)) return url;
    try {
      const ext = path.extname(baseName).replace('.', '').toLowerCase();
      const mime = EXT_TO_MIME[ext] || 'image/jpeg';
      const base64 = fs.readFileSync(fullPath).toString('base64');
      return `data:${mime};base64,${base64}`;
    } catch {
      return url;
    }
  }

  app.get('/api/backup/export', (_req, res) => {
    const payload = repo.exportBackup();
    const inlinedFootprints = (payload.footprints || []).map((fp) => ({
      ...fp,
      photos: (fp.photos || []).map((p) => ({
        ...p,
        url: inlineUploadUrl(p.url),
      })),
    }));
    const inlinedTrips = (payload.trips || []).map((t) => ({
      ...t,
      coverPhoto: t.coverPhoto ? inlineUploadUrl(t.coverPhoto) : null,
      days: (t.days || []).map((d) => ({
        ...d,
        items: (d.items || []).map((it) => ({
          ...it,
          // Dehydrate embedded footprint in backup export to prevent duplicate base64 bloat
          footprint: null,
        })),
      })),
    }));
    res.json({
      ...payload,
      footprints: inlinedFootprints,
      trips: inlinedTrips,
    });
  });

  app.post('/api/backup/import', (req, res) => {
    const body = req.body;
    const hasValidCollection =
      body &&
      typeof body === 'object' &&
      (Array.isArray(body.footprints) ||
        Array.isArray(body.trips) ||
        Array.isArray(body.wishes) ||
        Array.isArray(body.companions));
    if (!hasValidCollection) {
      res.status(400).json({ error: 'Invalid backup payload: expected footprints, trips, wishes, or companions array' });
      return;
    }
    try {
      repo.importBackup(body);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  const distDir = path.resolve(process.cwd(), 'dist');
  if (fs.existsSync(distDir)) {
    app.use(
      express.static(distDir, {
        etag: true,
        maxAge: 0,
        setHeaders: (res) => {
          res.setHeader('Cache-Control', 'no-cache');
        },
      })
    );
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return app;
}
