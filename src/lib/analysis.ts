/**
 * Channel and video data the hosted server (cloud/) returns for channel and video IDs, shared by
 * the server and the browser app. The server looks it up with the YouTube Data API (the API key
 * stays on the server); only IDs leave the device (see cloud-api.ts).
 */
import type { Msg } from './i18n/msg'

/** How many of a channel's newest uploads the hosted server returns for the card. */
export const RECENT_UPLOADS = 6

/** One of a channel's newest public uploads (playlistItems.list + videos.list). */
export interface UploadedVideo {
  id: string
  title: string
  /** Unix ms (contentDetails.videoPublishedAt). */
  publishedAt: number
  /** https://i.ytimg.com/… (16:9). */
  thumbnailUrl?: string
  /** Absent until videos.list ran, or when hidden. */
  viewCount?: number
  durationSec?: number
}

/** Per-channel data from the YouTube Data API, fetched by the hosted server. */
export interface ChannelEnrichment {
  /** False when the API returned no item (channel deleted/terminated). */
  found: boolean
  thumbnailUrl?: string
  /** e.g. "@name" (snippet.customUrl). */
  handle?: string
  /** Channel description (snippet.description). Untrusted text: never render as HTML. */
  description?: string
  /** Newest first, up to RECENT_UPLOADS. Empty = no public uploads. Absent = not fetched yet. */
  recentUploads?: UploadedVideo[]
  /** Absent when hidden by the channel. */
  subscriberCount?: number
  /** Public video count (statistics.videoCount). */
  videoCount?: number
  /** Channel creation time (snippet.publishedAt), Unix ms. */
  createdAt?: number
  /**
   * Newest upload (uploads playlist, contentDetails.videoPublishedAt), Unix ms.
   * null = the channel has no public uploads. Absent = not fetched yet.
   */
  lastUploadAt?: number | null
  /** Uploads within 90 / 365 days before `fetchedAt`, counted from the newest 50 uploads (max 50). */
  uploads90d?: number
  uploads365d?: number
  /** Unix ms of the API call. */
  fetchedAt: number
}

/** State of the hosted lookups for the stored import (cloud-sync.svelte.ts). */
export interface EnrichmentStatus {
  /** True once lookups ran. */
  enabled: boolean
  /** True when every subscribed channel and every watched video of them has data. */
  complete: boolean
  /** Channels / videos still without data (quota ran out, or not fetched yet). */
  pendingChannels: number
  pendingVideos: number
  /** Quota units spent today (Pacific time day, like the API quota). 0 in the browser. */
  unitsUsedToday: number
  /**
   * Message for the UI, e.g. quota exceeded: a catalog message. Plain Korean text in records
   * imported from the former local server.
   */
  error?: string | Msg
}

/** Videos up to this length count as Shorts when durations are known (YouTube's limit since 2024-10). */
export const SHORTS_MAX_SECONDS = 180
