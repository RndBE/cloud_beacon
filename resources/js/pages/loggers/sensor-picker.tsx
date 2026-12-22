import { Check, ChevronDown, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

/**
 * Sensor chooser for one Data Map slot. A centered popup instead of a dropdown: the sensor list
 * is long (Starlink.*, Router.*, ...), and a popup can be searched and read in full. Sensors that
 * another slot already maps are tagged with that slot, so a duplicate is visible before it is made.
 */
export function SensorPicker({
    slot,
    value,
    options,
    usedSlots,
    disabled,
    onSelect,
}: {
    slot: number;
    value: string;
    options: string[];
    /** sensor name → slots that map it (this slot excluded) */
    usedSlots: Map<string, number[]>;
    disabled?: boolean;
    onSelect: (name: string) => void;
}) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');

    // A saved name stays selectable even if the device no longer reports it.
    const unregistered =
        value !== '' && value !== 'none' && !options.includes(value);
    const all = useMemo(
        () => ['none', ...options, ...(unregistered ? [value] : [])],
        [options, unregistered, value],
    );
    const shown = useMemo(() => {
        const q = query.trim().toLowerCase();
        return q ? all.filter((name) => name.toLowerCase().includes(q)) : all;
    }, [all, query]);

    function choose(name: string) {
        onSelect(name);
        setOpen(false);
    }

    return (
        <>
            <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={disabled}
                className="flex-1 justify-between font-normal"
                onClick={() => {
                    setQuery('');
                    setOpen(true);
                }}
            >
                <span className="truncate">{value || '— pilih sensor —'}</span>
                <ChevronDown className="size-4 shrink-0 opacity-50" />
            </Button>
            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>Pilih sensor · slot {slot}</DialogTitle>
                        <DialogDescription>
                            Sensor yang sudah ada di slot lain diberi tanda.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="relative">
                        <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            autoFocus
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder="Cari sensor…"
                            className="pl-8"
                        />
                    </div>
                    <ul className="-mx-1 max-h-[55vh] space-y-0.5 overflow-y-auto px-1">
                        {shown.length === 0 && (
                            <li className="py-6 text-center text-sm text-muted-foreground">
                                Sensor tidak ditemukan.
                            </li>
                        )}
                        {shown.map((name) => {
                            const selected = name === value;
                            const used = usedSlots.get(name) ?? [];
                            return (
                                <li key={name}>
                                    <button
                                        type="button"
                                        onClick={() => choose(name)}
                                        className={`flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm transition-colors hover:bg-accent ${
                                            selected ? 'bg-accent' : ''
                                        }`}
                                    >
                                        <Check
                                            className={`size-4 shrink-0 ${selected ? 'opacity-100' : 'opacity-0'}`}
                                        />
                                        <span className="flex-1 truncate">
                                            {name}
                                            {name !== 'none' &&
                                                !options.includes(name) &&
                                                ' (tidak terdaftar)'}
                                        </span>
                                        {used.length > 0 && (
                                            <Badge
                                                variant="secondary"
                                                className="shrink-0 gap-1 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                            >
                                                <Check className="size-3" />
                                                Slot {used.join(', ')}
                                            </Badge>
                                        )}
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                </DialogContent>
            </Dialog>
        </>
    );
}
