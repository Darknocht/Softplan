import { Notifications } from "./components/Notifications";

import { useEffect, useState, useCallback } from 'react';
import './App.css';

import BottomNav from "./components/BottomNav.tsx";
import {
    BrowserRouter,
    Routes,
    Route,
    Navigate
} from 'react-router-dom';

import { List } from "./pages/List.tsx";
import { About } from "./pages/About.tsx";
import { Calendar } from "./pages/Calendar.tsx";
import { Login } from "./pages/Login.tsx";
import { Register } from "./pages/Register.tsx";

import { Box, Button, CircularProgress, Typography } from "@mui/material";
import LogoutIcon from "@mui/icons-material/Logout";
import Clarity from '@microsoft/clarity';

import planboxLogo from "./assets/planbox.png";
import { getCurrentUser } from "./api";
import type { User } from "./api";
import AccountCircleIcon from "@mui/icons-material/AccountCircle";

const projectId = "urha54l92k";

// Disable analytics during local development
if (import.meta.env.PROD) {
    Clarity.init(projectId);
}

function App() {

    const [token, setToken] = useState<string | null>(
        () => sessionStorage.getItem("token")
    );

    const [user, setUser] = useState<User | null>(null);

    const [checkingSession, setCheckingSession] = useState(
        () => Boolean(sessionStorage.getItem("token"))
    );

    // Handle user logout
    const handleLogout = useCallback(() => {
        sessionStorage.removeItem("token");
        setToken(null);
        setUser(null);
        setCheckingSession(false);
    }, []);

    useEffect(() => {
        document.title = "PlanBox";
    }, []);

    // Validate the existing session and handle expired tokens
    useEffect(() => {
        let active = true;

        window.addEventListener("auth:expired", handleLogout);

        if (sessionStorage.getItem("token")) {
            getCurrentUser()
                .then((currentUser) => {
                    if (active) {
                        setUser(currentUser);
                        setCheckingSession(false);
                    }
                })
        }

        return () => {
            active = false;
            window.removeEventListener(
                "auth:expired",
                handleLogout
            );
        };

    }, [handleLogout]);

    // Handle successful authentication
    function handleLogin(newToken: string, loggedInUser: User) {
        sessionStorage.setItem("token", newToken);
        setUser(loggedInUser);
        setToken(newToken);
    }

    const isLoggedIn = Boolean(token);

    // Wait until the existing session has been validated
    if (checkingSession) {
        return (
            <Box
                sx={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: 3
                }}
            >
                <Box
                    component="img"
                    src={planboxLogo}
                    alt="Logo of PlanBox"
                    sx={{ maxWidth: 200 }}
                />

                <CircularProgress />
            </Box>
        );
    }

    return (
        <>
            <Box
                component="img"
                sx={{
                    maxHeight: { xs: 233, md: 167 },
                    maxWidth: { xs: 350, md: 250 },
                    width: "90%",
                    objectFit: "contain"
                }}
                alt="Logo of PlanBox"
                src={planboxLogo}
            />

            <BrowserRouter>

                {isLoggedIn && (
                    <Box
                        sx={{
                            display: "flex",
                            justifyContent: "flex-end",
                            alignItems: "center",
                            flexWrap: "wrap",
                            gap: 1,
                            px: 1,
                            mb: 2
                        }}
                    >
                        <Box
                            data-clarity-mask="true"
                            sx={{
                                display: "flex",
                                alignItems: "center",
                                gap: 1,
                                color: "#433f58",
                                minWidth: 0
                            }}
                        >
                            <AccountCircleIcon />

                            <Typography
                                sx={{
                                    fontWeight: 600,
                                    overflowWrap: "anywhere"
                                }}
                            >
                                {user?.username}
                            </Typography>
                        </Box>

                        <Notifications key={user?.id} />
                        <Button
                            variant="outlined"
                            startIcon={<LogoutIcon />}
                            onClick={handleLogout}
                            sx={{
                                color: "#433f58",
                                borderColor: "#7fd3f9",
                                textTransform: "none"
                            }}
                        >
                            Logout
                        </Button>
                    </Box>
                )}

                <Routes>

                    <Route
                        path="/login"
                        element={
                            isLoggedIn
                                ? <Navigate to="/" replace />
                                : <Login onLogin={handleLogin} />
                        }
                    />

                    <Route
                        path="/register"
                        element={
                            isLoggedIn
                                ? <Navigate to="/" replace />
                                : <Register onLogin={handleLogin} />
                        }
                    />

                    <Route
                        path="/"
                        element={
                            isLoggedIn
                                ? <List />
                                : <Navigate to="/login" replace />
                        }
                    />

                    <Route
                        path="/calendar"
                        element={
                            isLoggedIn
                                ? <Calendar />
                                : <Navigate to="/login" replace />
                        }
                    />

                    <Route
                        path="/about"
                        element={
                            isLoggedIn
                                ? <About />
                                : <Navigate to="/login" replace />
                        }
                    />

                    <Route
                        path="*"
                        element={
                            <Navigate
                                to={isLoggedIn ? "/" : "/login"}
                                replace
                            />
                        }
                    />

                </Routes>

                {isLoggedIn && <BottomNav />}

            </BrowserRouter>
        </>
    );
}

export default App;
