import { useState } from "react";
import { Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogContentText,
    DialogTitle, Menu, MenuItem, Typography } from "@mui/material";
import ArrowDropDownIcon from "@mui/icons-material/ArrowDropDown";
import type { ShareRole, TaskShare } from "../api";
import { permissions } from "../permissions";

export type AccessAction = ShareRole | "remove" | "cancel";

type Props = {
    member: TaskShare;
    disabled: boolean;
    onConfirm: (member: TaskShare, action: AccessAction) => void;
};

export function AccessRow({ member, disabled, onConfirm }: Props) {
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const [action, setAction] = useState<AccessAction | null>(null);
    const pending = member.invitation_id != null;
    const fixed = member.is_creator || member.is_self;
    const name = member.username;
    const role = permissions[member.role].label;
    const button = action === "remove" ? "Remove member" : action === "cancel" ? "Cancel invitation" : "Save role";
    const removing = action === "cancel" || action === "remove";

    return (
        <Box component="li" sx={{ py: 1.25, display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap",
            borderBottom: 1, borderColor: "divider", "& .MuiButton-root": { textTransform: "none" } }}>
            <Box sx={{ flex: "1 1 100px", minWidth: 0, overflowWrap: "anywhere" }}>
                <Typography variant="body2" fontWeight={500}>{name}</Typography>
                {member.is_creator && <Typography variant="caption" color="text.secondary">Owner</Typography>}
                {!member.is_creator && member.is_self && <Typography variant="caption" color="text.secondary">You</Typography>}
            </Box>
            {(fixed || pending) && <Chip size="small" label={role} />}
            {!fixed && !pending && <>
                <Button size="small" variant="outlined" endIcon={<ArrowDropDownIcon />} disabled={disabled}
                    aria-label={`Change role for ${name}, current role: ${role}`} aria-haspopup="menu"
                    aria-expanded={Boolean(anchor)} onClick={event => setAnchor(event.currentTarget)}>
                    {role}
                </Button>
                <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
                    {(Object.keys(permissions) as ShareRole[]).map(value => (
                        <MenuItem key={value} selected={member.role === value} disabled={disabled || member.role === value}
                            onClick={() => { setAnchor(null); setAction(value); }}>
                            {permissions[value].label}
                        </MenuItem>
                    ))}
                </Menu>
            </>}
            {!fixed && <Button size="small" color="error" disabled={disabled}
                aria-label={pending ? `Cancel invitation for ${name}` : `Remove ${name}`}
                onClick={() => setAction(pending ? "cancel" : "remove")}>
                {pending ? "Cancel invitation" : "Remove"}
            </Button>}

            <Dialog open={!!action && !fixed} maxWidth="xs" fullWidth onClose={() => setAction(null)}
                aria-label={button} data-clarity-mask="true">
                <DialogTitle>{removing ? button + "?" : "Change role?"}</DialogTitle>
                <DialogContent>
                    <DialogContentText sx={{ overflowWrap: "anywhere" }}>
                        <strong>{name}</strong>
                        {action === "remove" ? " will lose access to this task. The task will remain available to everyone else."
                            : action === "cancel" ? " will no longer be able to accept this invitation."
                            : action && <> will change from {role} to <strong>{permissions[action].label}</strong>.
                                {" "}{permissions[action].hint}</>}
                        {member.role === "admin" && !pending && action !== "admin" &&
                            " Their pending invitations to this task will also be cancelled."}
                    </DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button autoFocus onClick={() => setAction(null)}>Back</Button>
                    <Button variant="contained" color={removing ? "error" : "primary"}
                        disabled={disabled || action === member.role}
                        onClick={() => { if (action) onConfirm(member, action); setAction(null); }}>
                        {button}
                    </Button>
                </DialogActions>
            </Dialog>
        </Box>
    );
}
