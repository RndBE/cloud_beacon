import {
    ChevronLeft,
    ChevronRight,
    Download,
    ImageOff,
    Images,
    RefreshCw,
    ZoomIn,
    ZoomOut,
} from 'lucide-react';
import {
    useCallback,
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
} from 'react';
import type { KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from '@/components/ui/card';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';

interface LoggerImage {
    id: number;
    url: string;
    size: number;
    receivedAt: string;
}

interface ImagesResponse {
    total: number;
    hasMore: boolean;
    images: LoggerImage[];
}

const ZOOM_MAX = 4;

// aria-disabled instead of disabled: a disabled button drops the focus it holds, and
// the viewer's arrow keys would stop working on reaching the first or last image.
const SOFT_DISABLED =
    'aria-disabled:pointer-events-none aria-disabled:opacity-50';

function formatSize(bytes: number): string {
    return bytes >= 1024 * 1024
        ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
        : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function ImageViewer({
    image,
    position,
    total,
    formatTime,
    onPrevious,
    onNext,
    onClose,
}: {
    image: LoggerImage;
    position: number;
    total: number;
    formatTime: (iso: string) => string;
    // null at either end.
    onPrevious: (() => void) | null;
    onNext: (() => void) | null;
    onClose: () => void;
}) {
    const { t } = useTranslation();
    // Remembered per image, so the next one starts unzoomed.
    const [zoomed, setZoomed] = useState({ id: image.id, zoom: 1 });
    const zoom = zoomed.id === image.id ? zoomed.zoom : 1;
    const areaRef = useRef<HTMLDivElement>(null);
    // The point at the middle of the view (0..1), kept in the middle across a zoom.
    const centre = useRef({ x: 0.5, y: 0.5 });

    function changeZoom(next: number) {
        const area = areaRef.current;
        if (area) {
            centre.current = {
                x: (area.scrollLeft + area.clientWidth / 2) / area.scrollWidth,
                y: (area.scrollTop + area.clientHeight / 2) / area.scrollHeight,
            };
        }
        setZoomed({
            id: image.id,
            zoom: Math.min(ZOOM_MAX, Math.max(1, next)),
        });
    }

    useLayoutEffect(() => {
        const area = areaRef.current;
        if (!area) return;
        area.scrollLeft =
            centre.current.x * area.scrollWidth - area.clientWidth / 2;
        area.scrollTop =
            centre.current.y * area.scrollHeight - area.clientHeight / 2;
    }, [zoom]);

    function onKeyDown(event: KeyboardEvent) {
        if (event.key === 'ArrowLeft') onPrevious?.();
        else if (event.key === 'ArrowRight') onNext?.();
        else if (event.key === '+' || event.key === '=') changeZoom(zoom + 1);
        else if (event.key === '-') changeZoom(zoom - 1);
        else return;
        event.preventDefault();
    }

    return (
        <Dialog open onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="gap-3 sm:max-w-5xl" onKeyDown={onKeyDown}>
                <div className="pr-10">
                    <DialogTitle>{formatTime(image.receivedAt)}</DialogTitle>
                    <DialogDescription>
                        {position} / {total} · {formatSize(image.size)}
                    </DialogDescription>
                </div>

                <div className="relative">
                    <div
                        ref={areaRef}
                        className="flex h-[65vh] overflow-auto rounded-md bg-muted"
                        onDoubleClick={() => changeZoom(zoom > 1 ? 1 : 2)}
                    >
                        <div
                            className="m-auto shrink-0"
                            style={{
                                width: `${zoom * 100}%`,
                                height: `${zoom * 100}%`,
                            }}
                        >
                            <img
                                src={image.url}
                                alt={formatTime(image.receivedAt)}
                                className="size-full object-contain"
                            />
                        </div>
                    </div>
                    <Button
                        variant="outline"
                        size="icon"
                        className={`${SOFT_DISABLED} absolute top-1/2 left-2 -translate-y-1/2 rounded-full bg-background shadow-md dark:bg-background`}
                        aria-label={t('loggerDetail.images_previous')}
                        aria-disabled={!onPrevious}
                        onClick={() => onPrevious?.()}
                    >
                        <ChevronLeft className="size-4" />
                    </Button>
                    <Button
                        variant="outline"
                        size="icon"
                        className={`${SOFT_DISABLED} absolute top-1/2 right-2 -translate-y-1/2 rounded-full bg-background shadow-md dark:bg-background`}
                        aria-label={t('loggerDetail.images_next')}
                        aria-disabled={!onNext}
                        onClick={() => onNext?.()}
                    >
                        <ChevronRight className="size-4" />
                    </Button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                        <Button
                            variant="outline"
                            size="icon"
                            className={SOFT_DISABLED}
                            aria-label={t('loggerDetail.images_zoom_out')}
                            aria-disabled={zoom <= 1}
                            onClick={() => changeZoom(zoom - 1)}
                        >
                            <ZoomOut className="size-4" />
                        </Button>
                        <span className="w-12 text-center text-xs text-muted-foreground tabular-nums">
                            {zoom * 100}%
                        </span>
                        <Button
                            variant="outline"
                            size="icon"
                            className={SOFT_DISABLED}
                            aria-label={t('loggerDetail.images_zoom_in')}
                            aria-disabled={zoom >= ZOOM_MAX}
                            onClick={() => changeZoom(zoom + 1)}
                        >
                            <ZoomIn className="size-4" />
                        </Button>
                    </div>
                    <Button asChild variant="outline" className="gap-1.5">
                        {/* No name here: the server sends one with the logger's ID and time. */}
                        <a href={image.url} download>
                            <Download className="size-4" />
                            {t('loggerDetail.images_download')}
                        </a>
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}

export function LoggerImagesCard({
    loggerId,
    timezone,
    timezoneAbbr,
}: {
    loggerId: string;
    timezone: string;
    timezoneAbbr: string;
}) {
    const { t, i18n } = useTranslation();
    const [data, setData] = useState<ImagesResponse | null>(null);
    const [loading, setLoading] = useState(true);
    const [failed, setFailed] = useState(false);
    const [openIndex, setOpenIndex] = useState<number | null>(null);

    // Without `before` the list starts over from the newest image.
    const load = useCallback(
        async (before?: number) => {
            try {
                const response = await fetch(
                    `/loggers/${loggerId}/images${before ? `?before=${before}` : ''}`,
                    { headers: { Accept: 'application/json' } },
                );
                if (!response.ok) throw new Error(String(response.status));
                const next = (await response.json()) as ImagesResponse;
                setData((current) =>
                    before && current
                        ? {
                              ...next,
                              images: [...current.images, ...next.images],
                          }
                        : next,
                );
                setFailed(false);
            } catch {
                setFailed(true);
            } finally {
                setLoading(false);
            }
        },
        [loggerId],
    );

    useEffect(() => {
        void load();
    }, [load]);

    function reload(before?: number) {
        if (loading) return;
        setLoading(true);
        void load(before);
    }

    const images = data?.images ?? [];
    const loadOlder = () => reload(images.at(-1)?.id);

    function show(index: number) {
        setOpenIndex(index);
        // Fetch ahead, so the viewer keeps going past the images already in the grid.
        if (data?.hasMore && index >= images.length - 3) loadOlder();
    }

    // The station's own clock, like the rest of this page.
    const formatTime = (iso: string) =>
        `${new Date(iso).toLocaleString(
            i18n.language === 'id' ? 'id-ID' : 'en-GB',
            {
                timeZone: timezone,
                dateStyle: 'medium',
                timeStyle: 'medium',
            },
        )} ${timezoneAbbr}`;

    const opened = openIndex === null ? undefined : images[openIndex];

    return (
        <Card>
            <CardHeader>
                <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1.5">
                        <CardTitle className="flex items-center gap-2">
                            <Images className="size-5" />{' '}
                            {t('loggerDetail.images_title')}
                        </CardTitle>
                        <CardDescription>
                            {t('loggerDetail.images_count', {
                                total: data?.total ?? 0,
                            })}
                        </CardDescription>
                    </div>
                    <Button
                        size="sm"
                        variant="outline"
                        className="gap-1.5"
                        disabled={loading}
                        onClick={() => reload()}
                    >
                        {loading ? (
                            <Spinner className="size-4" />
                        ) : (
                            <RefreshCw className="size-4" />
                        )}
                        {t('loggerDetail.images_refresh')}
                    </Button>
                </div>
            </CardHeader>
            <CardContent className="space-y-4">
                {failed && (
                    <p role="alert" className="text-sm text-destructive">
                        {t('loggerDetail.images_failed')}
                    </p>
                )}

                {!data && loading && (
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
                        {Array.from({ length: 6 }, (_, i) => (
                            <Skeleton key={i} className="aspect-[4/3]" />
                        ))}
                    </div>
                )}

                {data && images.length === 0 && (
                    <div className="flex flex-col items-center gap-2 rounded-md border border-dashed border-border/60 px-4 py-12 text-center">
                        <ImageOff className="size-7 text-muted-foreground" />
                        <p className="text-sm font-medium">
                            {t('loggerDetail.images_empty')}
                        </p>
                        <p className="text-sm text-muted-foreground">
                            {t('loggerDetail.images_empty_hint')}
                        </p>
                    </div>
                )}

                {images.length > 0 && (
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
                        {images.map((image, index) => (
                            <button
                                key={image.id}
                                type="button"
                                onClick={() => show(index)}
                                className="group cursor-pointer space-y-1.5 rounded-md text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                            >
                                <img
                                    src={image.url}
                                    alt=""
                                    loading="lazy"
                                    className="aspect-[4/3] w-full rounded-md border border-border/60 bg-muted object-cover transition-opacity group-hover:opacity-85"
                                />
                                <span className="block text-xs text-muted-foreground tabular-nums">
                                    {formatTime(image.receivedAt)}
                                </span>
                            </button>
                        ))}
                    </div>
                )}

                {data?.hasMore && (
                    <div className="flex justify-center">
                        <Button
                            variant="outline"
                            disabled={loading}
                            onClick={loadOlder}
                        >
                            {t('loggerDetail.images_load_more')}
                        </Button>
                    </div>
                )}
            </CardContent>

            {opened && openIndex !== null && (
                <ImageViewer
                    image={opened}
                    position={openIndex + 1}
                    total={data?.total ?? images.length}
                    formatTime={formatTime}
                    onPrevious={
                        openIndex > 0 ? () => show(openIndex - 1) : null
                    }
                    onNext={
                        openIndex < images.length - 1
                            ? () => show(openIndex + 1)
                            : null
                    }
                    onClose={() => setOpenIndex(null)}
                />
            )}
        </Card>
    );
}
