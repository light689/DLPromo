package app.dlpromo.android;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;
import java.util.regex.Pattern;

/** Short-lived ROOT session. The app can only send start, renew or release over stdin. */
final class FocusShell implements AutoCloseable {
    private static final Pattern PACKAGE = Pattern.compile("[a-zA-Z][a-zA-Z0-9_]*(?:\\.[a-zA-Z][a-zA-Z0-9_]*)+");
    private static final String ROOT = "[ \"$(/system/bin/id -u)\" = 0 ] || exit 1\n";
    private final Process process;

    static boolean validPackage(String name) {
        return name != null && name.length() <= 255 && PACKAGE.matcher(name).matches();
    }

    private static Process launch(String script) throws IOException {
        return new ProcessBuilder("su", "-c", script).redirectErrorStream(true).start();
    }

    static boolean available() {
        try {
            Process probe = launch(ROOT + "exit 0");
            try { return probe.waitFor(30, TimeUnit.SECONDS) && probe.exitValue() == 0; }
            finally { if (probe.isAlive()) probe.destroy(); }
        } catch (IOException | InterruptedException | SecurityException denied) {
            return false;
        }
    }

    static String script(int user, Set<String> names, boolean batch, boolean restoreOnly) {
        if (user < 0 || names.isEmpty()) throw new IllegalArgumentException();
        for (String name : names) if (!validPackage(name)) throw new IllegalArgumentException();
        String args = String.join(" ", names);
        // No command, user id, argument or package comes from the page or a remote service.
        String cmd = "/system/bin/cmd package \"$1\" --user " + user + " ";
        String apply = batch ? cmd + args + " </dev/null"
                : "for pkg in " + args + "; do " + cmd + "\"$pkg\" </dev/null; done";
        String preamble = ROOT + "apply() { " + apply + "; }\n";
        if (restoreOnly) return preamble + "apply unsuspend >/dev/null 2>&1\n";
        // No suspension until the caller confirms this is still the current work period.
        // Close, EOF, a lost heartbeat or a terminating signal all release the same set.
        return preamble + """
                printf R
                read -r -t 15 op || exit 1
                [ "$op" = start ] || exit 1
                trap 'apply unsuspend >/dev/null 2>&1' 0
                trap 'exit 0' HUP INT TERM
                trap '' PIPE
                apply suspend >/dev/null 2>&1
                printf A || exit 1
                while read -r -t 45 op && [ "$op" = keep ]; do :; done
                """;
    }

    static boolean restore(int user, Set<String> names, boolean batch) {
        try {
            Process recovery = launch(script(user, names, batch, true));
            try { return recovery.waitFor(35, TimeUnit.SECONDS) && recovery.exitValue() == 0; }
            finally { if (recovery.isAlive()) recovery.destroy(); }
        } catch (IOException | InterruptedException | SecurityException failure) {
            return false;
        }
    }

    FocusShell(int user, Set<String> names, boolean batch) throws IOException {
        this(launch(script(user, names, batch, false)));
    }

    FocusShell(Process process) { this.process = process; }

    private boolean expect(char marker, BooleanSupplier needed) throws IOException, InterruptedException {
        long until = System.nanoTime() + TimeUnit.SECONDS.toNanos(35);
        InputStream stream = process.getInputStream();
        while (needed.getAsBoolean() && System.nanoTime() < until) {
            if (stream.available() > 0) return stream.read() == marker;
            if (process.waitFor(50, TimeUnit.MILLISECONDS)) break;
        }
        return false;
    }

    boolean start(BooleanSupplier needed) throws IOException, InterruptedException {
        return expect('R', needed) && needed.getAsBoolean() && write("start\n") && expect('A', needed);
    }

    private boolean write(String op) {
        if (!process.isAlive()) return false;
        try {
            process.getOutputStream().write(op.getBytes(StandardCharsets.US_ASCII));
            process.getOutputStream().flush();
            return true;
        } catch (IOException closed) { return false; }
    }

    boolean renew() { return write("keep\n"); }

    @Override public void close() {
        write("release\n");
        try { process.getOutputStream().close(); } catch (IOException ignored) { }
        try {
            if (!process.waitFor(35, TimeUnit.SECONDS)) process.destroy();
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
        }
        try { process.getInputStream().close(); } catch (IOException ignored) { }
    }
}
