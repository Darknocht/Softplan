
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
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import RadioButtonUncheckedIcon from "@mui/icons-material/RadioButtonUnchecked";

import { Link as RouterLink } from "react-router-dom";
import axios from "axios";

import { register } from "../api";
import type { User } from "../api";

interface RegisterProps {
    onLogin: (token: string, user: User) => void;
}

export function Register({ onLogin }: RegisterProps) {

    const [username, setUsername] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");

    const [showPassword, setShowPassword] = useState(false);
    const [showConfirmPassword, setShowConfirmPassword] = useState(false);

    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);
    // Password requirements
    const passwordRules = [
        {
            label: "At least 8 characters",
            valid: password.length >= 8
        },
        {
            label: "At least one uppercase letter",
            valid: /[A-Z]/.test(password)
        },
        {
            label: "At least one lowercase letter",
            valid: /[a-z]/.test(password)
        },
        {
            label: "At least one number",
            valid: /[0-9]/.test(password)
        },
        {
            label: "At least one special character",
            valid: /[\p{P}\p{S}]/u.test(password)
        }
    ];

    const isPasswordValid =
        passwordRules.every((rule) => rule.valid) &&
        new TextEncoder().encode(password).length <= 72;

    const passwordScore = passwordRules.filter(
        (rule) => rule.valid
    ).length;

    // Handle registration form submission
    async function handleSubmit(event: FormEvent<HTMLFormElement>) {

        event.preventDefault();

        if (loading) return;

        setError("");

        // Validate username
        if (
            username.trim().length < 2 ||
            username.trim().length > 50 ||
            username.includes("@")
        ) {
            setError(
                "Username must be between 2 and 50 characters and cannot contain '@'."
            );
            return;
        }

        // Validate password length
        if (!isPasswordValid) {
            setError("Password does not meet the requirements.");
            return;
        }

        // Check if both passwords match
        if (password !== confirmPassword) {
            setError("Passwords do not match.");
            return;
        }

        setLoading(true);

        try {

            const response = await register(
                username.trim(),
                email.trim(),
                password
            );

            // Automatically log in after registration
            onLogin(response.token, response.user);

        } catch (err) {

            if (axios.isAxiosError(err)) {

                if (err.response?.status === 409) {
                    setError(
                        err.response.data?.error ||
                        "Email or username already in use."
                    );

                } else if (err.response?.status === 400) {
                    setError(
                        err.response.data?.error ||
                        "Please check your input."
                    );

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
                    Create an account
                </Typography>

                <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{ mb: 4 }}
                >
                    Start organizing your tasks.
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
                        label="Username"
                        name="username"
                        autoComplete="username"
                        value={username}
                        onChange={(event) =>
                            setUsername(event.target.value)
                        }
                        required
                        fullWidth
                        disabled={loading}
                        slotProps={{
                            htmlInput: {
                                maxLength: 50
                            }
                        }}
                    />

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
                        slotProps={{
                            htmlInput: {
                                maxLength: 255
                            }
                        }}
                    />

                    <TextField
                        label="Password"
                        type={showPassword ? "text" : "password"}
                        name="password"
                        autoComplete="new-password"
                        value={password}
                        onChange={(event) =>
                            setPassword(event.target.value)
                        }
                        helperText="Minimum 8 characters, maximum 72 characters."
                        required
                        fullWidth
                        disabled={loading}
                        slotProps={{
                            htmlInput: {
                                maxLength: 128
                            },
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

                    {/* Password requirements */}
                    <Box
                        sx={{
                            textAlign: "left",
                            bgcolor: "#f5faff",
                            borderRadius: 2,
                            p: 2,
                            mt: -1
                        }}
                    >
                        <Typography
                            variant="body2"
                            sx={{
                                fontWeight: 600,
                                color: "#433f58",
                                mb: 1
                            }}
                        >
                            Password requirements
                        </Typography>

                        {/* Password progress bar */}
                        <Box
                            sx={{
                                display: "flex",
                                gap: 0.5,
                                mb: 2
                            }}
                        >
                            {[1, 2, 3, 4, 5].map((level) => (
                                <Box
                                    key={level}
                                    sx={{
                                        flex: 1,
                                        height: 6,
                                        borderRadius: 2,
                                        bgcolor:
                                            passwordScore >= level
                                                ? passwordScore === 5
                                                    ? "#29965c"
                                                    : passwordScore >= 3
                                                        ? "#ed9c28"
                                                        : "#d32f2f"
                                                : "#e0e0e0"
                                    }}
                                />
                            ))}
                        </Box>

                        {passwordRules.map((rule) => (
                            <Box
                                key={rule.label}
                                sx={{
                                    display: "flex",
                                    alignItems: "center",
                                    gap: 1,
                                    mb: 0.5
                                }}
                            >
                                {rule.valid ? (
                                    <CheckCircleIcon
                                        sx={{
                                            fontSize: 18,
                                            color: "#29965c"
                                        }}
                                    />
                                ) : (
                                    <RadioButtonUncheckedIcon
                                        sx={{
                                            fontSize: 18,
                                            color: "#999999"
                                        }}
                                    />
                                )}

                                <Typography
                                    variant="caption"
                                    sx={{
                                        color: rule.valid
                                            ? "#29965c"
                                            : "#666666"
                                    }}
                                >
                                    {rule.label}
                                </Typography>
                            </Box>
                        ))}

                        {isPasswordValid && (
                            <Typography
                                variant="caption"
                                sx={{
                                    color: "#29965c",
                                    fontWeight: 600
                                }}
                            >
                                All password requirements met.
                            </Typography>
                        )}
                    </Box>

                    <TextField
                        label="Confirm password"
                        type={showConfirmPassword ? "text" : "password"}
                        name="confirmPassword"
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(event) =>
                            setConfirmPassword(event.target.value)
                        }
                        required
                        fullWidth
                        disabled={loading}
                        slotProps={{
                            htmlInput: {
                                maxLength: 128
                            },
                            input: {
                                endAdornment: (
                                    <InputAdornment position="end">
                                        <IconButton
                                            type="button"
                                            aria-label={
                                                showConfirmPassword
                                                    ? "Hide password confirmation"
                                                    : "Show password confirmation"
                                            }
                                            onClick={() =>
                                                setShowConfirmPassword(
                                                    !showConfirmPassword
                                                )
                                            }
                                            edge="end"
                                        >
                                            {showConfirmPassword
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
                            "Create account"
                        )}
                    </Button>

                </Box>

                <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{ mt: 3 }}
                >
                    Already have an account?{" "}
                    <Link
                        component={RouterLink}
                        to="/login"
                        underline="hover"
                        sx={{ fontWeight: 600 }}
                    >
                        Sign in
                    </Link>
                </Typography>

                <Typography
                    variant="caption"
                    color="text.secondary"
                    sx={{ display: "block", mt: 3 }}
                >
                    Your tasks. Your time. Your PlanBox.
                </Typography>

            </Paper>
        </Box>
    );
}
