import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Camera, MapPin } from 'lucide-react'
import { createIncident, uploadIncidentPhoto } from '../lib/api'
import { toast } from '../context/AuthContext'
import type { Incident, Severity } from '../lib/types'
import { ModalShell, Spinner } from './ui'

const inputCls =
  'w-full rounded-xl bg-black/40 px-3 py-2.5 text-sm text-white placeholder-zinc-600 ring-1 ring-white/10 outline-none transition focus:ring-2 focus:ring-red-500/60'
const labelCls = 'mb-1.5 block text-[11px] font-bold uppercase tracking-[0.14em] text-zinc-400'

export function ReportIncidentModal({
  services,
  onClose,
  onCreated,
}: {
  services: string[]
  onClose: () => void
  onCreated: (incident: Incident) => void
}) {
  const navigate = useNavigate()
  const [title, setTitle] = useState('')
  const [severity, setSeverity] = useState<Severity>('SEV2')
  const [service, setService] = useState(services[0] ?? 'payments-api')
  const [newService, setNewService] = useState('')
  const [description, setDescription] = useState('')
  const [photoUrl, setPhotoUrl] = useState('')
  const [photoFile, setPhotoFile] = useState<File | undefined>(undefined)
  const [photoPreview, setPhotoPreview] = useState<string | undefined>(undefined)
  const [lat, setLat] = useState('')
  const [lng, setLng] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [geoLoading, setGeoLoading] = useState(false)

  const effectiveService = service === '__new__' ? newService.trim() : service

  const canSubmit = useMemo(
    () => !!title.trim() && !!effectiveService && !submitting,
    [title, effectiveService, submitting],
  )

  const onFile = (file?: File) => {
    if (!file) return
    setPhotoFile(file)
    setPhotoPreview(URL.createObjectURL(file))
  }

  const useMyLocation = () => {
    if (!navigator.geolocation) {
      toast('error', 'Geolocation is not available in this browser.')
      return
    }
    setGeoLoading(true)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(pos.coords.latitude.toFixed(6))
        setLng(pos.coords.longitude.toFixed(6))
        setGeoLoading(false)
      },
      () => {
        setGeoLoading(false)
        toast('error', 'Could not read GPS position. Enter coordinates manually.')
      },
      { enableHighAccuracy: true, timeout: 8000 },
    )
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!canSubmit) return
    setSubmitting(true)
    // A chosen file is uploaded separately after creation (multipart);
    // never send the blob: preview URL to the backend — it is meaningless
    // to every other client and dies with this tab.
    const input = {
      title: title.trim(),
      description: description.trim() || undefined,
      severity,
      service: effectiveService,
      photoUrl: photoFile ? undefined : photoUrl.trim() || undefined,
      latitude: lat ? Number(lat) : undefined,
      longitude: lng ? Number(lng) : undefined,
    }
    try {
      let created = await createIncident(input)
      if (photoFile) {
        try {
          const uploadedUrl = await uploadIncidentPhoto(created.id, photoFile)
          created = { ...created, photoUrl: uploadedUrl ?? photoPreview }
        } catch {
          toast('warn', 'Incident created, but the field photo upload failed — it shows only in this browser for now.')
          created = { ...created, photoUrl: photoPreview }
        }
      }
      onCreated(created)
      toast('success', `Incident created: ${created.title}`)
      onClose()
      navigate(`/incidents/${created.id}`)
    } catch {
      // Backend unreachable — keep the report usable locally and open its war room.
      const local: Incident = {
        id: `local-${Date.now()}`,
        status: 'OPEN',
        createdAt: new Date().toISOString(),
        ...input,
        // Offline-only: keep the blob preview so the photo shows in this session.
        photoUrl: input.photoUrl ?? photoPreview,
      }
      try {
        const raw = localStorage.getItem('pulsesync_local_incidents')
        const list = raw ? (JSON.parse(raw) as Incident[]) : []
        localStorage.setItem('pulsesync_local_incidents', JSON.stringify([local, ...list]))
      } catch { /* storage unavailable — in-memory navigation still works */ }
      onCreated(local)
      toast('warn', 'Backend on :8000 unreachable — incident created locally for this demo session.')
      onClose()
      navigate(`/incidents/${local.id}`)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <ModalShell title="+ Report Incident" subtitle="Creates a new incident and opens its collaborative war room." onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className={labelCls} htmlFor="ri-title">Title *</label>
          <input
            id="ri-title"
            className={inputCls}
            placeholder="e.g. payments-api latency spike on POST /charge"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelCls} htmlFor="ri-sev">Severity</label>
            <select id="ri-sev" className={inputCls} value={severity} onChange={(e) => setSeverity(e.target.value as Severity)}>
              <option value="SEV1">SEV1 — Critical</option>
              <option value="SEV2">SEV2 — Major</option>
              <option value="SEV3">SEV3 — Minor</option>
            </select>
          </div>
          <div>
            <label className={labelCls} htmlFor="ri-service">Service</label>
            <select id="ri-service" className={inputCls} value={service} onChange={(e) => setService(e.target.value)}>
              {services.map((s) => <option key={s} value={s}>{s}</option>)}
              <option value="__new__">+ New service…</option>
            </select>
          </div>
        </div>

        {service === '__new__' && (
          <input className={inputCls} placeholder="New service name (e.g. search-api)" value={newService} onChange={(e) => setNewService(e.target.value)} required />
        )}

        <div>
          <label className={labelCls} htmlFor="ri-desc">Description</label>
          <textarea
            id="ri-desc"
            className={`${inputCls} min-h-[88px] resize-y`}
            placeholder="Impact, onset time, dashboards, first observations…"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>

        <div>
          <span className={labelCls}>Field photo</span>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-white/5 px-3 py-2.5 text-sm font-semibold text-zinc-200 ring-1 ring-white/10 transition hover:bg-white/10">
              <Camera className="h-4 w-4" /> Upload photo
              <input type="file" accept="image/*" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
            </label>
            <input
              className={`${inputCls} flex-1`}
              placeholder="…or paste photo URL"
              value={photoUrl}
              onChange={(e) => { setPhotoUrl(e.target.value); setPhotoPreview(undefined); setPhotoFile(undefined) }}
            />
          </div>
          {(photoPreview ?? photoUrl.trim()) && (
            <img src={photoPreview ?? photoUrl} alt="Incident field photo preview" className="mt-3 max-h-44 w-full rounded-xl object-cover ring-1 ring-white/10" />
          )}
        </div>

        <div>
          <span className={labelCls}>GPS coordinates</span>
          <div className="flex flex-wrap items-center gap-2">
            <input className={`${inputCls} w-32 flex-none`} placeholder="Latitude" inputMode="decimal" value={lat} onChange={(e) => setLat(e.target.value)} />
            <input className={`${inputCls} w-32 flex-none`} placeholder="Longitude" inputMode="decimal" value={lng} onChange={(e) => setLng(e.target.value)} />
            <button
              type="button"
              onClick={useMyLocation}
              disabled={geoLoading}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/5 px-3 py-2.5 text-sm font-semibold text-zinc-200 ring-1 ring-white/10 transition hover:bg-white/10 disabled:opacity-60"
            >
              {geoLoading ? <Spinner className="h-4 w-4" /> : <MapPin className="h-4 w-4" />} Use my location
            </button>
          </div>
        </div>

        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-xl bg-white/5 px-4 py-2.5 text-sm font-semibold text-zinc-300 ring-1 ring-white/10 transition hover:bg-white/10"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!canSubmit}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-red-600 to-orange-600 px-4 py-2.5 text-sm font-bold text-white shadow-lg shadow-red-600/25 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting && <Spinner className="h-4 w-4" />}
            {submitting ? 'Creating…' : 'Create incident'}
          </button>
        </div>
      </form>
    </ModalShell>
  )
}
