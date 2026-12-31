import { Alert, Button, List } from "@mui/material";
import { useTasks } from "../useLiveList";
import { TaskCard } from "./TaskCard";

interface Props {
    reload: boolean;
}

export default function TaskList({ reload }: Props) {
    const { tasks, failed, refresh, handleTaskDeleted, handleTaskUpdated } = useTasks(reload);

    return (
        <>
            {failed && <Alert severity="warning" action={<Button onClick={refresh}>Retry</Button>}>
                Could not refresh tasks.
            </Alert>}
            <List sx={{ width: "100%", minWidth: "80vw", maxWidth: 360, mx: "auto", pb: tasks.length ? 24 : 0 }}>
                {tasks.map(task => (
                    <TaskCard
                        key={task.id}
                        task={task}
                        onTaskDeleted={handleTaskDeleted}
                        onTaskUpdated={handleTaskUpdated}
                    />
                ))}
            </List>
        </>
    );
}
