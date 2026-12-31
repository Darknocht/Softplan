
import axios from "axios";
import type {Task} from "./Task";
import dayjs from "dayjs";
import customParseFormat from "dayjs/plugin/customParseFormat";

dayjs.extend(customParseFormat);

//ngrok http 3000 --url leary-tanisha-preeffectually.ngrok-free.dev to execute nrgok command

const API_URL =
    window.location.hostname === "localhost"
        ? "http://localhost:3000"
        : import.meta.env.VITE_API_URL;

const api = axios.create({
    baseURL: API_URL,
    //Our API is located on port 3000 locally or on the Render server
});

// Authentication types
export interface User {
    id: number | string;
    username: string;
    email: string;
    created_at: string;
}

export interface LoginResponse {
    token: string;
    user: User;
}

// Add the authentication token to API requests
api.interceptors.request.use((config) => {
    const token = sessionStorage.getItem("token");

    if (token) {
        config.headers.Authorization = `Bearer ${token}`;
    }

    return config;
});

// Handle invalid or expired authentication tokens
api.interceptors.response.use(
    (response) => response,
    (error: unknown) => {
        if (axios.isAxiosError(error)) {
            const token = sessionStorage.getItem("token");

            if (
                error.response?.status === 401 &&
                error.config?.url !== "auth/login" &&
                token &&
                error.config?.headers?.Authorization === `Bearer ${token}`
            ) {
                sessionStorage.removeItem("token");
                window.dispatchEvent(new Event("auth:expired"));
            }
        }

        return Promise.reject(error);
    }
);

//GET api/tasks
export async function getTasks(): Promise<Task[]> {
    //The api is located in the folder /api/
    const res = await api.get<Task[]>("tasks");
    return res.data.map(d => ({
        ...d,
        date: d.date ? dayjs(d.date, "YYYY-MM-DD") : null,
        time: d.time ? dayjs(d.time, ["HH:mm", "HH:mm:ss"]) : null
    }));
}

//POST api/tasks
export async function createTask(task: Omit<Task, "id">): Promise<Task> {
    //We don't need the id of the task, because we create automatically a new id (Omit)
    const payload = {
        ...task,
        date: task.date ? task.date.format("YYYY-MM-DD") : null,
        time: task.time ? task.time.format("HH:mm") : null,
    };

    const res = await api.post("tasks", payload);

    const d = res.data;
    return {
        ...d,
        date: d.date ? dayjs(d.date) : null,
        time: d.time ? dayjs(d.time, "HH:mm") : null,
    } as Task;
}

//PATCH api/tasks:{id}
export async function updateTaskStatus(id: number, status: Task["status"]): Promise<Task> {
    //We need only the status of the task
    const res = await api.patch(`tasks/${id}`, {status});
    const d = res.data;
    return {
        ...d,
        date: d.date ? dayjs(d.date) : null,
        time: d.time ? dayjs(d.time, "HH:mm") : null,
    } as Task;
}

//DELETE api/tasks:{id}
export async function deleteTask(id: number): Promise<void> {
    //We return nothing, so we don't need a variable
    await api.delete(`tasks/${id}`);
}

// POST /auth/login
export async function login(
    email: string,
    password: string
): Promise<LoginResponse> {
    const res = await api.post<LoginResponse>("auth/login", {
        email,
        password
    });

    return res.data;
}

// GET /auth/me
export async function getCurrentUser(): Promise<User> {
    const res = await api.get<User>("auth/me");

    return res.data;
}

// POST /auth/register
export async function register(
    username: string,
    email: string,
    password: string
): Promise<LoginResponse> {
    const res = await api.post<LoginResponse>("auth/register", {
        username,
        email,
        password
    });

    return res.data;
}

// Task sharing

export type ShareRole = NonNullable<Task["role"]>;

export interface SearchUser {
    id: number | string;
    username: string;
    email: string;
}

export interface TaskShare {
    user_id: number | string;
    username: string;
    email: string;
    role: ShareRole;
    is_creator?: boolean;
    is_self?: boolean;
    invitation_id?: number | string | null;
}

type TaskId = number | string;

// The request interceptor supplies the active session for authenticated requests.
export async function searchUsers(query: string): Promise<SearchUser[]> {
    const res = await api.get<SearchUser[]>("/users/search", { params: { q: query } });
    return res.data;
}

export async function getTaskShares(taskId: TaskId): Promise<TaskShare[]> {
    const res = await api.get<TaskShare[]>(`/tasks/${taskId}/shares`);
    return res.data;
}

export async function shareTask(
    taskId: TaskId,
    userId: TaskId,
    role: ShareRole
): Promise<TaskShare> {
    const res = await api.post<TaskShare>(`/tasks/${taskId}/shares`, { userId, role });
    return res.data;
}

export interface Invitation {
    id: TaskId;
    title: string;
    inviter: string;
    role: ShareRole;
    created_at: string;
}

export async function getInvitations(): Promise<Invitation[]> {
    return (await api.get<Invitation[]>("/invitations")).data;
}

export async function answerInvitation(id: TaskId, decision: "accept" | "decline"): Promise<void> {
    await api.post(`/invitations/${id}/${decision}`);
}

export async function updateShareRole(taskId: TaskId, userId: TaskId, role: ShareRole): Promise<void> {
    await api.patch(`/tasks/${taskId}/shares/${userId}`, { role });
}

export async function removeMember(taskId: TaskId, userId: TaskId): Promise<void> {
    await api.delete(`/tasks/${taskId}/shares/${userId}`);
}

export async function cancelInvitation(taskId: TaskId, id: TaskId): Promise<void> {
    await api.delete(`/tasks/${taskId}/invitations/${id}`);
}

export async function leaveTask(taskId: TaskId): Promise<void> {
    await api.delete(`/tasks/${taskId}/membership`);
}
