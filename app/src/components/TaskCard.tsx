import React, { useState } from 'react';
import {
    Alert, Chip, ListItem,
    ListItemText,
    Typography,
    Button,
    MenuItem,
    TextField,
    Box,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
} from '@mui/material';
import ShareIcon from '@mui/icons-material/ShareOutlined';
import DeleteIcon from '@mui/icons-material/Delete';
import CloseIcon from '@mui/icons-material/Close';
import type { Task } from '../Task';
import ExitToAppIcon from '@mui/icons-material/ExitToApp';
import { permissions } from '../permissions';
import { refreshTasks } from '../useLiveList';
import { deleteTask, leaveTask, updateTaskStatus } from '../api';
import { ShareTaskDialog } from './ShareTaskDialog';

interface Props {
    task: Task;
    onTaskDeleted?: (id: number) => void;
    onTaskUpdated?: (task: Task) => void;
}

const colorTask = (status: string) => {
    if (status === 'todo') return 'error.light';
    if (status === 'in-progress') return 'warning.light';
    return 'success.light';
};

export const TaskCard: React.FC<Props> = ({ task, onTaskDeleted, onTaskUpdated }) => {
    const isAdmin = task.role === 'admin';
    const canEdit = isAdmin || task.role === 'editor';
    const canLeave = task.role === 'subscriber' || task.role === 'editor';
    const [leaving, setLeaving] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
    const [isShareDialogOpen, setIsShareDialogOpen] = useState(false);

    // Open the confirmation dialog
    const handleOpenDeleteDialog = () => {
        setIsDeleteDialogOpen(true);
    };

    // Close the confirmation dialog
    const handleCloseDeleteDialog = () => {
        setIsDeleteDialogOpen(false);
    };

    const handleExit = async (action: 'leave' | 'delete') => {
        if (busy || (action === 'leave' ? !canLeave : !isAdmin)) return;
        setBusy(true);
        setError('');
        try {
            if (action === 'leave') await leaveTask(task.id);
            else await deleteTask(task.id);
            onTaskDeleted?.(task.id);
        } catch {
            setError(`Could not ${action} this task. Check your access and try again.`);
            refreshTasks();
        } finally {
            setBusy(false);
            setLeaving(false);
            handleCloseDeleteDialog();
        }
    };

    const handleStatusChange = async (status: Task['status']) => {
        if (!canEdit || busy) return;
        setBusy(true);
        setError('');
        try {
            const updated = await updateTaskStatus(task.id, status);
            onTaskUpdated?.(updated);
        } catch {
            setError('Could not change status. Check your access and try again.');
            refreshTasks();
        } finally {
            setBusy(false);
        }
    };

    return (
        <ListItem alignItems="flex-start" sx={{ px: 0, mb: 1 }}>
            <ListItemText
                disableTypography
                style={{ backgroundColor: 'white', borderRadius: 10, border: '1px solid #D9D9D9' }}
                secondary={
                    <>
                        <Box sx={{ display: 'flex', alignItems: 'flex-start' }}>
                            <Box
                                sx={{
                                    width: 20,
                                    height: 20,
                                    borderRadius: 1,
                                    display: 'inline-block',
                                    ml: 1,
                                    mr: 1,
                                    mt: 1,
                                    flexShrink: 0,
                                    bgcolor: colorTask(task.status),
                                }}
                            />
                            <Typography
                                component="span"
                                variant="h5"
                                sx={{
                                    color: 'text.primary',
                                    mr: 4.75,
                                    display: 'inline',
                                    wordBreak: 'break-word',
                                    maxWidth: '100%',
                                    textAlign: 'left',
                                }}
                            >
                                {task.title}
                            </Typography>
                        </Box>

                        <Typography
                            variant="body1"
                            sx={{
                                color: 'text.primary',
                                ml: 4.75,
                                mr: 4.75,
                                wordBreak: 'break-word',
                                maxWidth: '100%',
                            }}
                        >
                            {task.description}
                        </Typography>

                        <Box sx={{
                            display: 'flex', alignItems: 'center', flexWrap: 'wrap',
                            gap: 1.5, px: 1.75, mt: 2, mb: 1.5,
                        }}>
                            <TextField
                                size="small"
                                select
                                label="Status"
                                disabled={!canEdit || busy}
                                value={task.status}
                                onChange={event => handleStatusChange(event.target.value as Task['status'])}
                                sx={{ minWidth: 125 }}
                            >
                                <MenuItem value="todo">To do</MenuItem>
                                <MenuItem value="in-progress">In progress</MenuItem>
                                <MenuItem value="done">Done</MenuItem>
                            </TextField>

                            {(task.date || task.time) && (
                                <Typography variant="body2" fontWeight={600} color="text.secondary">
                                    {task.time ? task.time.format('hh:mm A') : ''}
                                    {task.date ? '  ' + task.date.format('DD/MM/YYYY') : ''}
                                </Typography>
                            )}

                            {canLeave && task.role && (
                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, ml: 'auto', flexWrap: 'wrap' }}>
                                    <Chip size="small" label={permissions[task.role].label} />
                                    <Button startIcon={<ExitToAppIcon />} variant="outlined" disabled={busy}
                                        onClick={() => setLeaving(true)} sx={{ textTransform: 'none', borderRadius: 8 }}>
                                        Leave task
                                    </Button>
                                </Box>
                            )}

                            {isAdmin && (
                                <Box sx={{
                                    display: 'flex', gap: 1, ml: 'auto', flexWrap: 'wrap',
                                    '& .MuiButton-root': { textTransform: 'none', borderRadius: 8, minHeight: 40 },
                                }}>
                                    <Button
                                        variant="outlined"
                                        startIcon={<ShareIcon />}
                                        onClick={() => setIsShareDialogOpen(true)}
                                    >
                                        Share
                                    </Button>
                                    <Button
                                        onClick={handleOpenDeleteDialog}
                                        color="error"
                                        variant="contained"
                                        startIcon={<DeleteIcon />}
                                    >
                                        Delete
                                    </Button>
                                </Box>
                            )}
                        </Box>

                        {error && <Alert severity="error" onClose={() => setError('')}>{error}</Alert>}
                        <Dialog open={canLeave && leaving}
                            onClose={busy ? undefined : () => setLeaving(false)}>
                            <DialogTitle>Leave task?</DialogTitle>
                            <DialogContent>
                                <DialogContentText sx={{ overflowWrap: 'anywhere' }}>
                                    You will lose access to <strong>{task.title}</strong>.
                                    Other members will keep the task. You will need a new invitation to return.
                                </DialogContentText>
                            </DialogContent>
                            <DialogActions>
                                <Button autoFocus disabled={busy} onClick={() => setLeaving(false)}>Cancel</Button>
                                <Button color="error" disabled={busy} onClick={() => handleExit('leave')}>Leave task</Button>
                            </DialogActions>
                        </Dialog>

                        {isAdmin && isShareDialogOpen && (
                            <ShareTaskDialog task={task} onClose={() => setIsShareDialogOpen(false)} />
                        )}

                        {/* Confirmation Dialog Component */}
                        <Dialog
                            open={isAdmin && isDeleteDialogOpen}
                            onClose={busy ? undefined : handleCloseDeleteDialog}
                            aria-labelledby="delete-dialog-title"
                            aria-describedby="delete-dialog-description"
                        >
                            <DialogTitle id="delete-dialog-title">
                                {"Confirm Deletion"}
                            </DialogTitle>
                            <DialogContent>
                                <DialogContentText id="delete-dialog-description">
                                    Are you sure you want to delete the task <strong>"{task.title}"</strong>?
                                    This action cannot be undone.
                                </DialogContentText>
                            </DialogContent>
                            <DialogActions sx={{ pb: 2, px: 3 }}>
                                <Button autoFocus disabled={busy} onClick={handleCloseDeleteDialog}
                                        color="inherit"
                                        variant="contained"
                                        startIcon={<CloseIcon />}
                                        sx={{
                                            mt: 2,
                                            float: 'right',
                                            mr: 2,
                                            textTransform: 'none',
                                            borderRadius: 8,
                                            boxShadow: 3,
                                        }}
                                >
                                    Cancel
                                </Button>
                                <Button
                                    disabled={busy}
                                    onClick={() => handleExit('delete')}
                                    color="error"
                                    variant="contained"
                                    startIcon={<DeleteIcon />}
                                    sx={{
                                        mt: 2,
                                        float: 'right',
                                        mr: 2,
                                        textTransform: 'none',
                                        borderRadius: 8,
                                        boxShadow: 3,
                                    }}
                                >
                                    Delete
                                </Button>
                            </DialogActions>
                        </Dialog>
                    </>
                }
            />
        </ListItem>
    );
};
