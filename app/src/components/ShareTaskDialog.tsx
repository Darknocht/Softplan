import { useCallback, useState } from "react";
import {
    Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle,
    MenuItem, Stack, TextField, Typography,
} from "@mui/material";
import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutline";
import SearchIcon from "@mui/icons-material/Search";
import ShareIcon from "@mui/icons-material/ShareOutlined";
import { cancelInvitation, getTaskShares, removeMember, searchUsers, shareTask, updateShareRole } from "../api";
import type { SearchUser, ShareRole, TaskShare } from "../api";
import type { Task } from "../Task";
import { permissions } from "../permissions";
import { useLiveList } from "../useLiveList";
import { AccessRow, type AccessAction } from "./AccessRow";

interface Props {
    task: Pick<Task, "id" | "title">;
    onClose: () => void;
}

export const ShareTaskDialog = ({ task, onClose }: Props) => {
    const [query, setQuery] = useState("");
    const [users, setUsers] = useState<SearchUser[]>([]);
    const [selected, setSelected] = useState<SearchUser | null>(null);
    const [chosenRole, setChosenRole] = useState<ShareRole | null>(null);
    const load = useCallback(() => getTaskShares(task.id), [task.id]);
    const { items: shares, loading, failed, refresh } = useLiveList(load);
    const activeMembers = shares.filter(m => m.invitation_id == null);
    const pending = shares.filter(m => m.invitation_id != null);
    const [busy, setBusy] = useState<"search" | "save" | null>(null);
    const [error, setError] = useState("");
    const [success, setSuccess] = useState("");

    // PostgreSQL may return an ID as a string even when the client expects a number.
    const existing = selected && shares.find(item => String(item.user_id) === String(selected.id));
    const role = chosenRole ?? existing?.role ?? "subscriber";
    const locked = existing?.is_creator || existing?.is_self || existing?.invitation_id != null;
    const canSave = selected && !busy && !loading && !failed && !locked && role !== existing?.role;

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

    async function save(operation: () => Promise<unknown>, message: string, failure: string) {
        if (busy || loading || failed) return;
        setBusy("save");
        setError("");
        setSuccess("");
        try {
            await operation();
            resetSelection();
            setQuery("");
            setSuccess(message);
        } catch {
            setError(failure);
        } finally {
            await refresh();
            setBusy(null);
        }
    }

    function manage(member: TaskShare, action: AccessAction) {
        if (member.is_creator || member.is_self) return;
        const fail = "Could not update access. Check the list and try again.";
        const id = member.invitation_id;
        if (action === "cancel") {
            if (id != null) void save(() => cancelInvitation(task.id, id), "Invitation cancelled.", fail);
        } else if (id == null) {
            if (action === "remove") {
                void save(() => removeMember(task.id, member.user_id), "Member removed.", fail);
            } else if (action !== member.role) {
                void save(() => updateShareRole(task.id, member.user_id, action), "Access updated.", fail);
            }
        }
    }

    function handleShare() {
        if (!canSave || !selected) return;
        if (existing) manage(existing, role);
        else void save(() => shareTask(task.id, selected.id, role), "Invitation sent.",
            "Could not send the invitation. Check the list and try again.");
    }

    function renderMember(member: TaskShare) {
        return <AccessRow key={`${member.user_id}-${member.invitation_id ?? "active"}-${member.role}`}
            member={member} disabled={!!busy || failed} onConfirm={manage} />;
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

            <DialogContent dividers data-clarity-mask="true">
                <Stack spacing={2}>
                    <Typography variant="body2" color="text.secondary">
                        New members get access only after they accept your invitation.
                    </Typography>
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
                        disabled={!!busy || !selected || loading || failed || !!locked}
                        onChange={event => { setChosenRole(event.target.value as ShareRole); setError(""); }}
                        helperText={existing?.is_creator
                            ? "The owner's access cannot be changed."
                            : existing?.is_self ? "You cannot change your own access."
                            : existing?.invitation_id != null ? "Invitation pending. Cancel it before inviting again."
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
                        {failed && <Alert severity="warning" action={<Button onClick={refresh}>Retry</Button>}>
                            {success ? "Could not refresh the list." : "Could not load current access."}
                        </Alert>}
                        <Box component="ul" aria-labelledby="shared-with" sx={{ m: 0, p: 0 }}>
                            {activeMembers.map(renderMember)}
                        </Box>
                    </Box>
                    {pending.length > 0 && <Box>
                        <Typography component="h3" variant="subtitle1" fontWeight={600} id="invited">
                            Pending invitations
                        </Typography>
                        <Box component="ul" aria-labelledby="invited" sx={{ m: 0, p: 0 }}>
                            {pending.map(renderMember)}
                        </Box>
                    </Box>}
                </Stack>
            </DialogContent>

            <DialogActions sx={{ px: 3, py: 2 }}>
                <Button onClick={onClose} disabled={saving} sx={{ textTransform: "none" }}>Close</Button>
                <Button
                    variant="contained" disabled={!canSave} onClick={handleShare}
                    sx={{ textTransform: "none", borderRadius: 8, px: 2.5 }}
                >
                    {saving ? "Saving…" : existing?.invitation_id != null ? "Invited" : existing ? "Update access" : "Send invitation"}
                </Button>
            </DialogActions>
        </Dialog>
    );
};
