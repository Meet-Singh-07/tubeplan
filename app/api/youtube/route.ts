import { NextResponse } from "next/server";
import {
  parseChaptersFromDescription,
  parseIsoDuration,
  parseYouTubeUrl,
} from "@/lib/youtube";
import type { YouTubeApiError, YouTubeSource, YouTubeVideo } from "@/types";

const YT_API_BASE = "https://www.googleapis.com/youtube/v3";
const MAX_PLAYLIST_VIDEOS = 200;
const VIDEO_BATCH_SIZE = 50;

interface YtThumbnailSet {
  maxres?: { url: string };
  standard?: { url: string };
  high?: { url: string };
  medium?: { url: string };
  default?: { url: string };
}

interface YtVideoItem {
  id: string;
  snippet?: {
    title?: string;
    channelTitle?: string;
    description?: string;
    thumbnails?: YtThumbnailSet;
  };
  contentDetails?: {
    duration?: string;
  };
  status?: {
    privacyStatus?: string;
  };
}

interface YtPlaylistItem {
  contentDetails?: {
    videoId?: string;
  };
  snippet?: {
    title?: string;
    resourceId?: {
      videoId?: string;
    };
  };
}

function pickThumbnail(thumbnails?: YtThumbnailSet, videoId?: string): string {
  return (
    thumbnails?.high?.url ??
    thumbnails?.medium?.url ??
    thumbnails?.standard?.url ??
    thumbnails?.default?.url ??
    (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : "")
  );
}

function errorResponse(
  error: string,
  code: YouTubeApiError["code"],
  status: number
) {
  return NextResponse.json<YouTubeApiError>({ error, code }, { status });
}

async function fetchYouTubeJson<T>(url: string): Promise<{
  ok: boolean;
  status: number;
  data?: T;
  apiReason?: string;
  apiMessage?: string;
}> {
  const res = await fetch(url, { cache: "no-store" });
  const json = await res.json().catch(() => ({}));

  if (!res.ok) {
    const apiError = (json as { error?: { message?: string; errors?: { reason?: string }[] } })
      ?.error;
    return {
      ok: false,
      status: res.status,
      apiReason: apiError?.errors?.[0]?.reason,
      apiMessage: apiError?.message,
    };
  }

  return { ok: true, status: res.status, data: json as T };
}

function mapVideoItem(item: YtVideoItem): YouTubeVideo | null {
  const title = item.snippet?.title?.trim();
  if (!title || title === "Private video" || title === "Deleted video") {
    return null;
  }
  if (item.status?.privacyStatus === "private") {
    return null;
  }

  const durationSeconds = parseIsoDuration(item.contentDetails?.duration ?? "");
  if (durationSeconds <= 0) {
    // Skip upcoming premieres or live streams with 0 duration
    return null;
  }

  const description = item.snippet?.description ?? "";
  const chapters = parseChaptersFromDescription(description, durationSeconds);

  return {
    videoId: item.id,
    title,
    channelTitle: item.snippet?.channelTitle ?? "YouTube",
    thumbnailUrl: pickThumbnail(item.snippet?.thumbnails, item.id),
    durationSeconds,
    description,
    chapters,
  };
}

async function batchFetchVideos(
  videoIds: string[],
  apiKey: string
): Promise<{ videos: Map<string, YouTubeVideo>; error?: { message: string; code: YouTubeApiError["code"]; status: number } }> {
  const map = new Map<string, YouTubeVideo>();

  for (let i = 0; i < videoIds.length; i += VIDEO_BATCH_SIZE) {
    const batch = videoIds.slice(i, i + VIDEO_BATCH_SIZE);
    const params = new URLSearchParams({
      part: "contentDetails,snippet,status",
      id: batch.join(","),
      key: apiKey,
    });

    const result = await fetchYouTubeJson<{ items?: YtVideoItem[] }>(
      `${YT_API_BASE}/videos?${params.toString()}`
    );

    if (!result.ok) {
      if (result.apiReason === "quotaExceeded") {
        return {
          videos: map,
          error: {
            message:
              "YouTube API daily quota exceeded. Try again later or use the Demo Playlist.",
            code: "QUOTA_EXCEEDED",
            status: 429,
          },
        };
      }
      return {
        videos: map,
        error: {
          message:
            result.apiMessage || "Failed to fetch video details from YouTube.",
          code: "API_ERROR",
          status: result.status >= 400 ? result.status : 502,
        },
      };
    }

    for (const raw of result.data?.items ?? []) {
      const mapped = mapVideoItem(raw);
      if (mapped) {
        map.set(mapped.videoId, mapped);
      }
    }
  }

  return { videos: map };
}

export async function POST(request: Request) {
  let body: { url?: unknown };
  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON request body.", "INVALID_URL", 400);
  }

  const rawUrl = typeof body.url === "string" ? body.url.trim() : "";
  if (!rawUrl) {
    return errorResponse("Please paste a YouTube playlist or video URL.", "INVALID_URL", 400);
  }

  const parsed = parseYouTubeUrl(rawUrl);
  if (!parsed) {
    return errorResponse(
      "That doesn't look like a valid YouTube playlist or video URL. Try pasting a youtube.com/playlist?list=..., youtube.com/watch?v=..., or youtu.be/... link.",
      "INVALID_URL",
      400
    );
  }

  const apiKey = process.env.YOUTUBE_API_KEY?.trim();
  if (!apiKey || apiKey === "your_api_key_here") {
    return errorResponse(
      "YOUTUBE_API_KEY is not configured in .env.local. Add a YouTube Data API v3 key to fetch live URLs, or click \"Try Demo Playlist\" to explore immediately.",
      "MISSING_API_KEY",
      503
    );
  }

  if (parsed.type === "video") {
    const { videos, error } = await batchFetchVideos([parsed.id], apiKey);
    if (error) {
      return errorResponse(error.message, error.code, error.status);
    }

    const video = videos.get(parsed.id);
    if (!video) {
      return errorResponse(
        "This video could not be found, is private, or is an active live stream without a fixed duration.",
        "NOT_FOUND",
        404
      );
    }

    const source: YouTubeSource = {
      type: "video",
      sourceId: video.videoId,
      sourceUrl: `https://www.youtube.com/watch?v=${video.videoId}`,
      title: video.title,
      channelTitle: video.channelTitle,
      thumbnailUrl: video.thumbnailUrl,
      videos: [video],
      skippedCount: 0,
    };

    return NextResponse.json<YouTubeSource>(source);
  }

  // Playlist flow
  const playlistMetaParams = new URLSearchParams({
    part: "snippet",
    id: parsed.id,
    key: apiKey,
  });

  const metaRes = await fetchYouTubeJson<{
    items?: {
      id: string;
      snippet?: {
        title?: string;
        channelTitle?: string;
        thumbnails?: YtThumbnailSet;
      };
    }[];
  }>(`${YT_API_BASE}/playlists?${playlistMetaParams.toString()}`);

  if (!metaRes.ok) {
    if (metaRes.apiReason === "quotaExceeded") {
      return errorResponse(
        "YouTube API daily quota exceeded. Try again later or use the Demo Playlist.",
        "QUOTA_EXCEEDED",
        429
      );
    }
    return errorResponse(
      metaRes.apiMessage || "Could not load playlist metadata from YouTube.",
      "API_ERROR",
      metaRes.status >= 400 ? metaRes.status : 502
    );
  }

  const playlistMeta = metaRes.data?.items?.[0];
  if (!playlistMeta) {
    return errorResponse(
      "Playlist not found or set to Private. Make sure the playlist is Public or Unlisted.",
      "PRIVATE_OR_EMPTY",
      404
    );
  }

  // Paginate playlistItems up to MAX_PLAYLIST_VIDEOS (200)
  const orderedVideoIds: string[] = [];
  let pageToken: string | undefined = undefined;
  let totalRawItems = 0;

  while (orderedVideoIds.length < MAX_PLAYLIST_VIDEOS) {
    const itemsParams = new URLSearchParams({
      part: "snippet,contentDetails",
      playlistId: parsed.id,
      maxResults: "50",
      key: apiKey,
    });
    if (pageToken) {
      itemsParams.set("pageToken", pageToken);
    }

    const itemsRes = await fetchYouTubeJson<{
      items?: YtPlaylistItem[];
      nextPageToken?: string;
    }>(`${YT_API_BASE}/playlistItems?${itemsParams.toString()}`);

    if (!itemsRes.ok) {
      if (itemsRes.status === 404 || itemsRes.apiReason === "playlistNotFound") {
        return errorResponse(
          "This playlist is private or no longer available.",
          "PRIVATE_OR_EMPTY",
          404
        );
      }
      if (itemsRes.apiReason === "quotaExceeded") {
        return errorResponse(
          "YouTube API daily quota exceeded. Try again later or use the Demo Playlist.",
          "QUOTA_EXCEEDED",
          429
        );
      }
      return errorResponse(
        itemsRes.apiMessage || "Failed to fetch playlist items from YouTube.",
        "API_ERROR",
        itemsRes.status >= 400 ? itemsRes.status : 502
      );
    }

    const pageItems = itemsRes.data?.items ?? [];
    totalRawItems += pageItems.length;

    for (const item of pageItems) {
      if (orderedVideoIds.length >= MAX_PLAYLIST_VIDEOS) break;
      const vid =
        item.contentDetails?.videoId ?? item.snippet?.resourceId?.videoId;
      const itemTitle = item.snippet?.title;
      if (
        vid &&
        itemTitle !== "Private video" &&
        itemTitle !== "Deleted video"
      ) {
        orderedVideoIds.push(vid);
      }
    }

    pageToken = itemsRes.data?.nextPageToken;
    if (!pageToken || pageItems.length === 0) break;
  }

  if (orderedVideoIds.length === 0) {
    return errorResponse(
      "This playlist has no playable public videos.",
      "PRIVATE_OR_EMPTY",
      404
    );
  }

  // Batch fetch full video details (50 at a time)
  const { videos: videoMap, error: batchError } = await batchFetchVideos(
    orderedVideoIds,
    apiKey
  );
  if (batchError) {
    return errorResponse(batchError.message, batchError.code, batchError.status);
  }

  const finalVideos: YouTubeVideo[] = [];
  for (const vid of orderedVideoIds) {
    const v = videoMap.get(vid);
    if (v) finalVideos.push(v);
  }

  if (finalVideos.length === 0) {
    return errorResponse(
      "All videos in this playlist are private, deleted, or unavailable.",
      "PRIVATE_OR_EMPTY",
      404
    );
  }

  const skippedCount = Math.max(0, totalRawItems - finalVideos.length);
  const source: YouTubeSource = {
    type: "playlist",
    sourceId: parsed.id,
    sourceUrl: `https://www.youtube.com/playlist?list=${parsed.id}`,
    title: playlistMeta.snippet?.title ?? "Untitled YouTube Playlist",
    channelTitle: playlistMeta.snippet?.channelTitle,
    thumbnailUrl:
      pickThumbnail(playlistMeta.snippet?.thumbnails) ||
      finalVideos[0]?.thumbnailUrl,
    videos: finalVideos,
    skippedCount,
  };

  return NextResponse.json<YouTubeSource>(source);
}
