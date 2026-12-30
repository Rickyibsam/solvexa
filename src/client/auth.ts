import { createAuthClient } from "@neon/auth";

const auth = createAuthClient(`${window.location.origin}/api/auth`);

const gate = document.querySelector<HTMLElement>("#auth-gate")!;
const appShell = document.querySelector<HTMLElement>("#app-shell")!;
const form = document.querySelector<HTMLFormElement>("#auth-form")!;
const title = document.querySelector<HTMLElement>("#auth-title")!;
const submit = document.querySelector<HTMLButtonElement>("#auth-submit")!;
const nameField = document.querySelector<HTMLElement>("#name-field")!;
const nameInput = document.querySelector<HTMLInputElement>("#auth-name")!;
const emailInput = document.querySelector<HTMLInputElement>("#auth-email")!;
const emailField = emailInput.closest<HTMLElement>(".auth-field")!;
const passwordInput = document.querySelector<HTMLInputElement>("#auth-password")!;
const message = document.querySelector<HTMLElement>("#auth-message")!;
const modeSwitch = document.querySelector<HTMLButtonElement>("#auth-mode-switch")!;
const forgot = document.querySelector<HTMLButtonElement>("#forgot-password")!;
const signOut = document.querySelector<HTMLButtonElement>("#sign-out")!;
const userLabel = document.querySelector<HTMLElement>("#signed-in-user")!;

let mode: "signin" | "signup" | "reset" = "signin";

function showMessage(value: string, error = false) {
  message.textContent = value;
  message.dataset.kind = error ? "error" : "info";
}
function setMode(next: "signin" | "signup" | "reset") {
  mode = next;
  form.reset();
  showMessage("");
  nameField.hidden = next !== "signup";
  emailField.hidden = next === "reset";
  passwordInput.autocomplete = next === "signup" ? "new-password" : "current-password";
  title.textContent = next === "signup" ? "Create your account" : next === "reset" ? "Reset your password" : "Welcome back";
  submit.textContent = next === "signup" ? "Create account" : next === "reset" ? "Save new password" : "Sign in";
  modeSwitch.hidden = next === "reset";
  modeSwitch.textContent = next === "signup" ? "Already have an account? Sign in" : "New to Solvexa? Create account";
  forgot.hidden = next !== "signin";
  passwordInput.hidden = next === "reset" ? false : false;
  passwordInput.required = true;
  passwordInput.placeholder = next === "reset" ? "New password (at least 8 characters)" : "Password";
  passwordInput.minLength = 8;
  if (next === "reset") {
    passwordInput.value = "";
    passwordInput.autocomplete = "new-password";
  }
}
async function refreshSession() {
  const result = await auth.getSession();
  const user = result.data?.user;
  if (user) {
    gate.hidden = true;
    appShell.hidden = false;
    userLabel.textContent = user.name || user.email;
    return true;
  }
  appShell.hidden = true;
  gate.hidden = false;
  return false;
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  submit.disabled = true;
  showMessage(mode === "signin" ? "Signing in…" : mode === "signup" ? "Creating account…" : "Updating password…");
  try {
    const email = emailInput.value.trim();
    const password = passwordInput.value;
    if (mode === "signup") {
      const result = await auth.signUp.email({ email, password, name: nameInput.value.trim() });
      if (result.error) throw new Error(result.error.message || "Could not create your account.");
      const signedIn = await refreshSession();
      if (!signedIn) {
        setMode("signin");
        emailInput.value = email;
        showMessage("Account created. Please sign in with your new password.");
      }
    } else if (mode === "signin") {
      const result = await auth.signIn.email({ email, password });
      if (result.error) throw new Error(result.error.message || "Email or password is incorrect.");
      await refreshSession();
    } else {
      const token = new URLSearchParams(window.location.search).get("token");
      if (!token) throw new Error("Password reset link is missing or invalid. Request a new reset email.");
      const result = await auth.resetPassword({ newPassword: password, token });
      if (result.error) throw new Error(result.error.message || "Could not reset password.");
      window.history.replaceState({}, "", "/");
      setMode("signin");
      showMessage("Password updated. Sign in with your new password.");
    }
  } catch (error) {
    showMessage(error instanceof Error ? error.message : "Authentication failed. Please try again.", true);
  } finally {
    submit.disabled = false;
  }
});

modeSwitch.addEventListener("click", () => setMode(mode === "signin" ? "signup" : "signin"));
forgot.addEventListener("click", async () => {
  const email = emailInput.value.trim();
  if (!email) {
    showMessage("Enter your email address first, then choose Forgot password.", true);
    emailInput.focus();
    return;
  }
  forgot.disabled = true;
  try {
    const result = await auth.requestPasswordReset({
      email,
      redirectTo: `${window.location.origin}/?reset=1`
    });
    if (result.error) throw new Error(result.error.message || "Could not send reset email.");
    showMessage("If the email is registered, a password reset link has been sent.");
  } catch (error) {
    showMessage(error instanceof Error ? error.message : "Could not send reset email.", true);
  } finally {
    forgot.disabled = false;
  }
});
signOut.addEventListener("click", async () => {
  await auth.signOut();
  await refreshSession();
  setMode("signin");
});

async function start() {
  const params = new URLSearchParams(window.location.search);
  if (params.get("reset") === "1") setMode("reset");
  else setMode("signin");
  try {
    const signedIn = await refreshSession();
    if (!signedIn && params.get("reset") === "1") showMessage(params.get("token") ? "Enter a new password from your reset email." : "Reset link is missing its token. Request another reset email.", !params.get("token"));
  } catch {
    showMessage("Could not reach the sign-in service. Please refresh in a moment.", true);
  }
}
void start();
