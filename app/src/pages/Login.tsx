
import { useState } from "react";
import type { FormEvent } from "react";
import {
    Box,
    Paper,
    Typography,
    TextField,
    Button,
    Alert,
    IconButton,
    InputAdornment,
    CircularProgress,
    Link
} from "@mui/material";

import Visibility from "@mui/icons-material/Visibility";
import VisibilityOff from "@mui/icons-material/VisibilityOff";
import axios from "axios";
import { Link as RouterLink } from "react-router-dom";

import { login } from "../api";
import type { User } from "../api";

// Props received from the main App component
interface LoginProps {
    onLogin: (token: string, user: User) => void;
}

export function Login({ onLogin }: LoginProps) {

    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);

    // Handle login form submission
    async function handleSubmit(event: FormEvent<HTMLFormElement>) {

        event.preventDefault();

        if (loading) return;

        setError("");
        setLoading(true);

        try {
            const response = await login(email.trim(), password);

            // Notify App about the successful login
            onLogin(response.token, response.user);

        } catch (err) {

            if (axios.isAxiosError(err)) {

                if (err.response?.status === 401) {
                    setError("Invalid email or password.");

                } else if (err.response?.status === 400) {
                    setError("Please enter a valid email and password.");

                } else if (!err.response) {
                    setError("Unable to connect to the server.");

                } else {
                    setError("Something went wrong. Please try again.");
                }

            } else {
                setError("An unexpected error occurred.");
            }

        } finally {
            setLoading(false);
        }
    }

    return (
        <Box
            sx={{
                display: "flex",
                justifyContent: "center",
                alignItems: "center",
                px: 2,
                py: 4
            }}
        >
            <Paper
                elevation={3}
                sx={{
                    width: "100%",
                    maxWidth: 400,
                    p: { xs: 3, sm: 4 },
                    borderRadius: 4,
                    bgcolor: "#ffffff",
                    boxSizing: "border-box"
                }}
            >

                <Typography
                    component="h1"
                    variant="h4"
                    sx={{
                        fontWeight: 700,
                        color: "#433f58",
                        mb: 1
                    }}
                >
                    Welcome back!
                </Typography>

                <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{ mb: 4 }}
                >
                    Sign in to manage your tasks.
                </Typography>

                {error && (
                    <Alert
                        severity="error"
                        sx={{ mb: 2, textAlign: "left" }}
                    >
                        {error}
                    </Alert>
                )}

                <Box
                    component="form"
                    data-clarity-mask="true"
                    onSubmit={handleSubmit}
                    sx={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 3
                    }}
                >

                    <TextField
                        label="Email address"
                        type="email"
                        name="email"
                        autoComplete="email"
                        value={email}
                        onChange={(event) =>
                            setEmail(event.target.value)
                        }
                        required
                        fullWidth
                        disabled={loading}
                    />

                    <TextField
                        label="Password"
                        type={showPassword ? "text" : "password"}
                        name="password"
                        autoComplete="current-password"
                        value={password}
                        onChange={(event) =>
                            setPassword(event.target.value)
                        }
                        required
                        fullWidth
                        disabled={loading}
                        slotProps={{
                            input: {
                                endAdornment: (
                                    <InputAdornment position="end">
                                        <IconButton
                                            type="button"
                                            aria-label={
                                                showPassword
                                                    ? "Hide password"
                                                    : "Show password"
                                            }
                                            onClick={() =>
                                                setShowPassword(!showPassword)
                                            }
                                            edge="end"
                                        >
                                            {showPassword
                                                ? <VisibilityOff />
                                                : <Visibility />
                                            }
                                        </IconButton>
                                    </InputAdornment>
                                )
                            }
                        }}
                    />

                    <Button
                        type="submit"
                        variant="contained"
                        fullWidth
                        disabled={loading}
                        sx={{
                            bgcolor: "#7fd3f9",
                            color: "#433f58",
                            fontWeight: 700,
                            textTransform: "none",
                            fontSize: "1rem",
                            py: 1.5,
                            borderRadius: 2,
                            "&:hover": {
                                bgcolor: "#5bbce8"
                            }
                        }}
                    >
                        {loading ? (
                            <CircularProgress
                                size={24}
                                color="inherit"
                            />
                        ) : (
                            "Sign in"
                        )}
                    </Button>

                </Box>

                <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{ mt: 3 }}
                >
                    Don't have an account?{" "}
                    <Link
                        component={RouterLink}
                        to="/register"
                        underline="hover"
                        sx={{ fontWeight: 600 }}
                    >
                        Sign up
                    </Link>
                </Typography>

                <Typography
                    variant="caption"
                    color="text.secondary"
                    sx={{ display: "block", mt: 4 }}
                >
                    Your tasks. Your time. Your PlanBox.
                </Typography>

            </Paper>
        </Box>
    );
}
