import { useState } from "react";
import NotificationsNoneIcon from "@mui/icons-material/NotificationsNone";
import { Alert, Badge, Box, Button, Chip, Dialog, DialogActions, DialogContent,
    DialogTitle, Stack, Typography } from "@mui/material";
import { answerInvitation, getInvitations, type Invitation } from "../api";
import { permissions } from "../permissions";
import { refreshTasks, useLiveList } from "../useLiveList";

export function Notifications() {
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState("");
    const [error, setError] = useState(false);
    const { items, change, failed, loading, refresh } = useLiveList(getInvitations);

    async function respond(invite: Invitation, decision: "accept" | "decline") {
        if (busy) return;
        setBusy(true);
        setError(false);
        setMessage("");
        try {
            await answerInvitation(invite.id, decision);
            change(old => old.filter(i => i.id !== invite.id));
            setMessage(decision === "accept" ? "Invitation accepted. Check your task list." : "Invitation declined.");
            if (decision === "accept") refreshTasks();
        } catch {
            setError(true);
            setMessage("Could not respond. The invitation may have changed. Check the list and try again.");
            void refresh();
        } finally {
            setBusy(false);
        }
    }

    return (
        <>
            <Button variant="outlined" aria-label={`Notifications (${items.length})`}
                sx={{ textTransform: "none", borderColor: "#7fd3f9", gap: 1, minWidth: 42, px: { xs: 1, sm: 2 } }}
                onClick={() => { setOpen(true); setMessage(""); void refresh(); }}
            >
                <Badge badgeContent={items.length} color="primary" max={99}>
                    <NotificationsNoneIcon />
                </Badge>
                <Box component="span" sx={{ display: { xs: "none", sm: "inline" } }}>Notifications</Box>
            </Button>
            <Dialog open={open} fullWidth maxWidth="xs" aria-labelledby="invitations-title"
                onClose={busy ? undefined : () => setOpen(false)}
                slotProps={{ paper: { sx: { borderRadius: 3, m: 2, width: "calc(100% - 32px)" } } }}>
                <DialogTitle id="invitations-title">Task invitations</DialogTitle>
                <DialogContent dividers data-clarity-mask="true">
                    <Stack spacing={1.5}>
                        {message && <Alert severity={error ? "error" : "success"}>{message}</Alert>}
                        {failed && <Alert severity="warning" action={<Button onClick={refresh}>Retry</Button>}>
                            Could not refresh invitations.
                        </Alert>}
                        {loading && <Typography role="status">Loading invitations…</Typography>}
                        {!loading && !failed && !items.length &&
                            <Typography color="text.secondary">No pending invitations.</Typography>}
                        {items.map(invite => (
                            <Box key={invite.id} component="article" aria-label={invite.title}
                                sx={{ border: 1, borderColor: "divider", p: 2, borderRadius: 2, overflowWrap: "anywhere" }}>
                                <Typography fontWeight={600}>{invite.title}</Typography>
                                <Typography variant="body2" color="text.secondary">
                                    Invited by {invite.inviter}
                                </Typography>
                                <Chip size="small" sx={{ my: 1 }} label={permissions[invite.role].label} />
                                <Typography variant="body2">{permissions[invite.role].hint}</Typography>
                                <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap", mt: 2 }}>
                                    <Button variant="contained" disabled={busy || failed}
                                        onClick={() => respond(invite, "accept")}>Accept</Button>
                                    <Button color="inherit" disabled={busy || failed}
                                        onClick={() => respond(invite, "decline")}>Decline</Button>
                                </Stack>
                            </Box>
                        ))}
                    </Stack>
                </DialogContent>
                <DialogActions><Button disabled={busy} onClick={() => setOpen(false)}>Close</Button></DialogActions>
            </Dialog>
        </>
    );
}
