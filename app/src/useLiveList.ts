import { useCallback, useEffect, useRef, useState } from "react";
import { getTasks } from "./api";
import type { Task } from "./Task";

// One refresh per visible list. A slow response cannot undo a more recent change.
export function useLiveList<T>(load: () => Promise<T[]>, reload = false, event?: string) {
    const [items, setItems] = useState<T[]>([]);
    const [failed, setFailed] = useState(false);
    const [loading, setLoading] = useState(true);
    const version = useRef(0);
    const inFlight = useRef(false);

    const refresh = useCallback(async () => {
        const request = ++version.current;
        inFlight.current = true;
        try {
            const rows = await load();
            if (request === version.current) {
                setItems(rows);
                setFailed(false);
            }
        } catch {
            if (request === version.current) {
                setFailed(true);
            }
        } finally {
            if (request === version.current) {
                inFlight.current = false;
                setLoading(false);
            }
        }
    }, [load]);

    const invalidate = useCallback(() => {
        ++version.current;
        inFlight.current = false;
    }, []);

    useEffect(() => {
        void refresh();
        function visible() {
            if (!document.hidden) void refresh();
        }
        const timer = window.setInterval(() => {
            if (!inFlight.current) visible();
        }, 12000);
        window.addEventListener("focus", visible);
        document.addEventListener("visibilitychange", visible);
        if (event) window.addEventListener(event, refresh);
        return () => {
            invalidate();
            window.clearInterval(timer);
            window.removeEventListener("focus", visible);
            document.removeEventListener("visibilitychange", visible);
            if (event) window.removeEventListener(event, refresh);
        };
    }, [refresh, reload, event, invalidate]);

    function change(update: (current: T[]) => T[]) {
        invalidate();
        setLoading(false);
        setItems(update);
    }

    return { items, failed, loading, refresh, change };
}

export function refreshTasks() {
    window.dispatchEvent(new Event("tasks:changed"));
}

export function useTasks(reload = false) {
    const { items: tasks, change, failed, refresh } = useLiveList(getTasks, reload, "tasks:changed");

    const handleTaskDeleted = (id: number) => change(rows => rows.filter(t => t.id !== id));
    const handleTaskUpdated = (updated: Task) =>
        change(rows => rows.map(t => t.id === updated.id ? updated : t));

    return { tasks, failed, refresh, handleTaskDeleted, handleTaskUpdated };
}
