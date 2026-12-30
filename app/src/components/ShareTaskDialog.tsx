import { useEffect, useState } from "react";
import {
    Alert,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    MenuItem,
    TextField,
    Typography,
} from "@mui/material";

import {
    searchUsers,
    getTaskShares,
    shareTask,
} from "../api";

import type {
    SearchUser,
    ShareRole,
    TaskShare,
} from "../api";

interface ShareTaskDialogProps {
    taskId: number;
    onClose: () => void;
}

export const ShareTaskDialog = ({
    taskId,
    onClose,
}: ShareTaskDialogProps) => {
    const [query, setQuery] = useState("");
    const [users, setUsers] = useState<SearchUser[]>([]);
    const [selectedUser, setSelectedUser] =
        useState<SearchUser | null>(null);

    const [role, setRole] = useState<ShareRole>("subscriber");
    const [shares, setShares] = useState<TaskShare[]>([]);
    const [error, setError] = useState("");
    const [success, setSuccess] = useState("");
    const [busy, setBusy] = useState(false);
    const [loadingShares, setLoadingShares] = useState(true);
    const [listWarning, setListWarning] = useState("");

    useEffect(() => {
        let active = true;

        getTaskShares(taskId)
            .then((data) => {
                if (active) setShares(data);
            })
            .catch(() => {
                if (active) {
                    setListWarning("Freigaben konnten nicht geladen werden.");
                }
            })
            .finally(() => {
                if (active) setLoadingShares(false);
            });

        return () => {
            active = false;
        };
    }, [taskId]);

    const handleSearch = async () => {
        if (busy || !query.trim()) return;

        setError("");
        setSuccess("");
        setSelectedUser(null);
        setUsers([]);
        setBusy(true);

        try {
            const results = await searchUsers(query.trim());
            setUsers(results);

            if (results.length === 0) {
                setError("Kein Benutzer gefunden.");
            }
        } catch {
            setError("Benutzersuche fehlgeschlagen.");
        } finally {
            setBusy(false);
        }
    };

    const handleShare = async () => {
        if (busy || loadingShares || !selectedUser) return;

        setError("");
        setSuccess("");
        setBusy(true);

        try {
            await shareTask(taskId, selectedUser.email, role);
            setRole("subscriber");
            setListWarning("");
            setSuccess("Aufgabe erfolgreich geteilt.");
            setSelectedUser(null);
            setUsers([]);
            setQuery("");

            try {
                const updatedShares = await getTaskShares(taskId);
                setShares(updatedShares);
            } catch {
                setShares([]);
                setListWarning("Die Freigabeliste konnte nicht aktualisiert werden. Öffne den Dialog erneut.");
            }
        } catch {
            setError("Aufgabe konnte nicht geteilt werden. Bitte versuche es erneut.");
        } finally {
            setBusy(false);
        }
    };

    const handleClose = () => {
        if (!busy) onClose();
    };

    return (
        <Dialog
            open
            aria-labelledby="share-task-title"
            onClose={handleClose}
            fullWidth
            maxWidth="sm"
        >
            <DialogTitle id="share-task-title">Aufgabe teilen</DialogTitle>

            <DialogContent>
                <TextField
                    label="Benutzername oder E-Mail"
                    value={query}
                    onChange={(event) => {
                        setQuery(event.target.value);
                        setError("");
                        setSuccess("");
                        setUsers([]);
                        setSelectedUser(null);
                    }}
                    fullWidth
                    disabled={busy}
                    margin="normal"
                    slotProps={{ htmlInput: { maxLength: 100 } }}
                />

                <Button
                    onClick={handleSearch}
                    disabled={busy || !query.trim()}
                >
                    Suchen
                </Button>

                {users.map((user) => (
                    <Button
                        key={user.id}
                        fullWidth
                        variant={
                            selectedUser?.id === user.id
                                ? "contained"
                                : "outlined"
                        }
                        onClick={() => setSelectedUser(user)}
                        aria-pressed={selectedUser?.id === user.id}
                        disabled={busy}
                        sx={{ my: 0.5 }}
                    >
                        {user.username} ({user.email})
                    </Button>
                ))}

                <TextField
                    select
                    label="Berechtigung"
                    value={role}
                    onChange={(event) =>
                        setRole(event.target.value as ShareRole)
                    }
                    disabled={busy}
                    fullWidth
                    margin="normal"
                >
                    <MenuItem value="subscriber">Nur lesen</MenuItem>
                    <MenuItem value="editor">Bearbeiten</MenuItem>
                    <MenuItem value="admin">Administrieren</MenuItem>
                </TextField>

                {error && <Alert severity="error">{error}</Alert>}
                {success && <Alert severity="success">{success}</Alert>}

                <Typography variant="subtitle1" sx={{ mt: 2 }}>
                    Bestehende Freigaben
                </Typography>

                {loadingShares && <Typography role="status">Freigaben werden geladen …</Typography>}
                {listWarning && <Alert severity="warning">{listWarning}</Alert>}
                {shares.map((share) => (
                    <Typography key={share.user_id} variant="body2">
                        {share.username} – {share.role}
                        {share.is_creator ? " (Ersteller)" : ""}
                    </Typography>
                ))}
            </DialogContent>

            <DialogActions>
                <Button onClick={handleClose} disabled={busy}>
                    Schließen
                </Button>

                <Button
                    variant="contained"
                    onClick={handleShare}
                    disabled={!selectedUser || busy || loadingShares}
                >
                    Teilen
                </Button>
            </DialogActions>
        </Dialog>
    );
};
