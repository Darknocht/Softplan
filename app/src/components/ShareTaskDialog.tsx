import { useEffect, useState } from "react";
import {
    Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle,
    MenuItem, Stack, TextField, Typography,
} from "@mui/material";
import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutline";
import SearchIcon from "@mui/icons-material/Search";
import ShareIcon from "@mui/icons-material/ShareOutlined";
import { getTaskShares, searchUsers, shareTask } from "../api";
import type { SearchUser, ShareRole, TaskShare } from "../api";
import type { Task } from "../Task";

const permissions: Record<ShareRole, { label: string; hint: string }> = {
    subscriber: { label: "Read only", hint: "Can view this task." },
    editor: { label: "Editor", hint: "Can view this task and change its status." },
    admin: { label: "Administrator", hint: "Can edit, share and delete this task." },
};

interface Props {
    task: Pick<Task, "id" | "title">;
    onClose: () => void;
}

export const ShareTaskDialog = ({ task, onClose }: Props) => {
    const [query, setQuery] = useState("");
    const [users, setUsers] = useState<SearchUser[]>([]);
    const [selected, setSelected] = useState<SearchUser | null>(null);
    const [chosenRole, setChosenRole] = useState<ShareRole | null>(null);
    const [shares, setShares] = useState<TaskShare[]>([]);
    const [loading, setLoading] = useState(true);
    const [listError, setListError] = useState("");
    const [busy, setBusy] = useState<"search" | "save" | null>(null);
    const [error, setError] = useState("");
    const [success, setSuccess] = useState("");

    useEffect(() => {
        let active = true;
        getTaskShares(task.id)
            .then(data => {
                if (active) setShares(data);
            })
            .catch(() => {
                if (active) setListError("Could not load current access. Reopen this dialog to retry.");
            })
            .finally(() => {
                if (active) setLoading(false);
            });
        return () => { active = false; };
    }, [task.id]);

    // PostgreSQL may return an ID as a string even when the client expects a number.
    const existing = selected && shares.find(item => String(item.user_id) === String(selected.id));
    const role = chosenRole ?? existing?.role ?? "subscriber";
    const canSave = selected && !busy && !loading && !listError
        && !existing?.is_creator && role !== existing?.role;

    function resetSelection() {
        setUsers([]);
        setSelected(null);
        setChosenRole(null);
        setError("");
        setSuccess("");
    }

    async function handleSearch() {
        const term = query.trim();
        if (busy || !term) return;
        resetSelection();
        setBusy("search");
        try {
            const results = await searchUsers(term);
            setUsers(results);
            if (results.length === 0) setError("No users found.");
        } catch {
            setError("Could not search for users. Please try again.");
        } finally {
            setBusy(null);
        }
    }

    async function handleShare() {
        if (!canSave || !selected) return;
        setBusy("save");
        setError("");
        try {
            await shareTask(task.id, selected.email, role);
            resetSelection();
            setQuery("");
            setSuccess(existing ? "Access updated." : "Task shared successfully.");
            try {
                setShares(await getTaskShares(task.id));
            } catch {
                setShares([]);
                setListError("Could not refresh the list. Reopen this dialog to see current access.");
            }
        } catch {
            setError("Could not share this task. Please try again.");
        } finally {
            setBusy(null);
        }
    }

    const saving = busy === "save";
    return (
        <Dialog
            open fullWidth maxWidth="sm"
            aria-labelledby="share-task-title"
            aria-describedby="share-task-name"
            onClose={saving ? undefined : onClose}
            slotProps={{ paper: { sx: { borderRadius: 3, m: 2, width: "calc(100% - 32px)" } } }}
        >
            <DialogTitle id="share-task-title" sx={{ display: "flex", alignItems: "center", gap: 1, pb: 0.5 }}>
                <ShareIcon color="primary" /> Share task
            </DialogTitle>
            <Typography id="share-task-name" color="text.secondary" sx={{ px: 3, pb: 2, overflowWrap: "anywhere" }}>
                {task.title}
            </Typography>

            <DialogContent dividers>
                <Stack spacing={2}>
                    <Box
                        component="form"
                        onSubmit={event => { event.preventDefault(); void handleSearch(); }}
                        sx={{ display: "flex", gap: 1, flexWrap: "wrap", pt: 0.5 }}
                    >
                        <TextField
                            autoFocus size="small" label="Username or email" value={query}
                            onChange={event => { setQuery(event.target.value); resetSelection(); }}
                            disabled={!!busy} autoComplete="off"
                            slotProps={{ htmlInput: { maxLength: 100 } }}
                            sx={{ flex: "1 1 176px" }}
                        />
                        <Button
                            type="submit" variant="outlined" startIcon={<SearchIcon />}
                            disabled={!!busy || !query.trim()} sx={{ textTransform: "none", minHeight: 40 }}
                        >
                            {busy === "search" ? "Searching…" : "Search"}
                        </Button>
                    </Box>

                    {users.length > 0 && (
                        <Stack spacing={0.75} sx={{ maxHeight: 170, overflowY: "auto" }}>
                            {users.map(user => {
                                const active = selected?.id === user.id;
                                return (
                                    <Button
                                        key={user.id} aria-pressed={active} disabled={!!busy}
                                        onClick={() => {
                                            if (!active) setChosenRole(null);
                                            setSelected(user);
                                            setError("");
                                        }}
                                        sx={{
                                            textTransform: "none", justifyContent: "space-between",
                                            textAlign: "left", px: 1.5, py: 1, borderRadius: 2,
                                            border: 1, borderColor: active ? "primary.main" : "divider",
                                            bgcolor: active ? "action.selected" : "background.paper",
                                        }}
                                    >
                                        <Box component="span" sx={{ overflowWrap: "anywhere", minWidth: 0 }}>
                                            <Typography component="span" display="block" fontWeight={600} color="text.primary">
                                                {user.username}
                                            </Typography>
                                            <Typography component="span" variant="body2" color="text.secondary">
                                                {user.email}
                                            </Typography>
                                        </Box>
                                        {active && <CheckCircleOutlineIcon color="primary" />}
                                    </Button>
                                );
                            })}
                        </Stack>
                    )}

                    <TextField
                        select size="small" label="Permission" value={role}
                        disabled={!!busy || !selected || loading || !!listError || !!existing?.is_creator}
                        onChange={event => { setChosenRole(event.target.value as ShareRole); setError(""); }}
                        helperText={existing?.is_creator
                            ? "The owner's access cannot be changed."
                            : permissions[role].hint}
                    >
                        {Object.entries(permissions).map(([value, { label }]) =>
                            <MenuItem key={value} value={value}>{label}</MenuItem>
                        )}
                    </TextField>

                    {error && <Alert severity="error">{error}</Alert>}
                    {success && <Alert role="status" severity="success">{success}</Alert>}

                    <Box>
                        <Typography component="h3" variant="subtitle1" fontWeight={600} id="shared-with">
                            Shared with
                        </Typography>
                        {loading && <Typography role="status">Loading access…</Typography>}
                        {listError && <Alert severity="warning">{listError}</Alert>}
                        <Box component="ul" aria-labelledby="shared-with" sx={{ m: 0, p: 0 }}>
                            {shares.map(share => (
                                <Box
                                    key={share.user_id} component="li"
                                    sx={{ display: "flex", alignItems: "center", gap: 1, py: 0.8, flexWrap: "wrap" }}
                                >
                                    <Typography variant="body2" sx={{ overflowWrap: "anywhere", minWidth: 0 }}>
                                        {share.username}
                                    </Typography>
                                    {share.is_creator && <Typography variant="caption" color="text.secondary">Owner</Typography>}
                                    <Chip size="small" label={permissions[share.role].label} sx={{ ml: "auto" }} />
                                </Box>
                            ))}
                        </Box>
                    </Box>
                </Stack>
            </DialogContent>

            <DialogActions sx={{ px: 3, py: 2 }}>
                <Button onClick={onClose} disabled={saving} sx={{ textTransform: "none" }}>Close</Button>
                <Button
                    variant="contained" disabled={!canSave} onClick={handleShare}
                    sx={{ textTransform: "none", borderRadius: 8, px: 2.5 }}
                >
                    {saving ? "Saving…" : existing ? "Update access" : "Share"}
                </Button>
            </DialogActions>
        </Dialog>
    );
};
