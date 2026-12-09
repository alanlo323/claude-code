using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using Microsoft.Win32;

// Launches this checkout from whichever directory the executable lives in.
// The coding session always starts in SessionDirectory.
// --install registers the executable in the Start menu and the Windows apps list.

[assembly: AssemblyTitle("Claude Code")]
[assembly: AssemblyProduct("Claude Code")]
[assembly: AssemblyDescription("Interactive AI coding assistant")]
[assembly: AssemblyCompany("claude-code-best")]

internal static class Program
{
    const string AppName = "Claude Code";
    const string AppId = "ClaudeCode.CLI";
    const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\ClaudeCode";
    const string SessionDirectory = @"O:\ClaudeSandbox";
    const string SessionCwdVariable = "CLAUDE_CODE_SESSION_CWD";

    [STAThread]
    static int Main(string[] args)
    {
        try
        {
            SetCurrentProcessExplicitAppUserModelID(AppId);
            if (args.Length == 1 && Is(args[0], "--install")) return Install();
            if (args.Length == 1 && Is(args[0], "--uninstall")) return Uninstall();
            if (args.Length != 0) return Usage();
            return Run();
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine(ex.Message);
            Pause();
            return 1;
        }
    }

    static int Run()
    {
        string repo = RepositoryDirectory();
        EnsureRepository(repo);
        Directory.CreateDirectory(SessionDirectory);
        string bun = FindBun();
        if (bun == null)
        {
            Console.Error.WriteLine("Bun was not found. Install Bun, or add bun.exe to PATH.");
            Pause();
            return 1;
        }

        string bunDir = Path.GetDirectoryName(bun);
        string path = Environment.GetEnvironmentVariable("PATH") ?? "";
        Environment.SetEnvironmentVariable("PATH", bunDir + ";" + path);
        Console.Title = AppName;
        SetConsoleOutputCP(65001);
        SetConsoleCP(65001);

        ProcessStartInfo start = new ProcessStartInfo();
        start.FileName = bun;
        start.Arguments = "run --silent dev";
        start.WorkingDirectory = repo;
        start.UseShellExecute = false;
        start.EnvironmentVariables[SessionCwdVariable] = SessionDirectory;
        using (Process process = Process.Start(start))
        {
            if (process == null) throw new InvalidOperationException("Could not start Bun.");
            process.WaitForExit();
            if (process.ExitCode != 0)
            {
                Console.WriteLine();
                Console.WriteLine("bun run dev exited with code " + process.ExitCode + ".");
                Pause();
            }
            return process.ExitCode;
        }
    }

    static int Install()
    {
        string repo = RepositoryDirectory();
        string exe = ExecutablePath();
        EnsureRepository(repo);
        Directory.CreateDirectory(StartMenuDirectory());
        string shortcut = ShortcutPath();
        CreateShortcut(shortcut, exe, SessionDirectory);
        TrySetAppUserModelId(shortcut);
        WriteUninstallKey(repo, exe);
        SHChangeNotify(0x08000000, 0, IntPtr.Zero, IntPtr.Zero);
        Console.WriteLine("Added \"" + AppName + "\" to the Start menu and the Windows apps list.");
        Console.WriteLine(shortcut);
        return 0;
    }

    static int Uninstall()
    {
        string shortcut = ShortcutPath();
        if (File.Exists(shortcut)) File.Delete(shortcut);
        try { Registry.CurrentUser.DeleteSubKeyTree(UninstallKey, false); }
        catch (ArgumentException) { }
        SHChangeNotify(0x08000000, 0, IntPtr.Zero, IntPtr.Zero);
        Console.WriteLine("Removed \"" + AppName + "\" from the Start menu and the Windows apps list.");
        return 0;
    }

    static int Usage()
    {
        Console.WriteLine(AppName);
        Console.WriteLine("  (no arguments)  Start bun run dev in " + SessionDirectory);
        Console.WriteLine("  --install       Add the Start menu and Windows apps entry");
        Console.WriteLine("  --uninstall     Remove that entry");
        return 1;
    }

    static void EnsureRepository(string repo)
    {
        if (!File.Exists(Path.Combine(repo, "package.json")))
        {
            throw new InvalidOperationException(
                AppName + " must stay in the repository root. package.json was not found in " + repo);
        }
    }

    static string RepositoryDirectory()
    {
        return Path.GetDirectoryName(ExecutablePath());
    }

    static string ExecutablePath()
    {
        string path = Assembly.GetExecutingAssembly().Location;
        if (string.IsNullOrEmpty(path)) throw new InvalidOperationException("Could not locate this program.");
        return path;
    }

    static string StartMenuDirectory()
    {
        return Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
            @"Microsoft\Windows\Start Menu\Programs");
    }

    static string ShortcutPath()
    {
        return Path.Combine(StartMenuDirectory(), AppName + ".lnk");
    }

    static string FindBun()
    {
        string path = Environment.GetEnvironmentVariable("PATH");
        if (!string.IsNullOrEmpty(path))
        {
            string[] dirs = path.Split(new char[] { ';' }, StringSplitOptions.RemoveEmptyEntries);
            for (int i = 0; i < dirs.Length; i++)
            {
                string dir = dirs[i].Trim().Trim('"');
                if (dir.Length == 0) continue;
                string candidate = Path.Combine(dir, "bun.exe");
                if (File.Exists(candidate)) return Path.GetFullPath(candidate);
            }
        }
        string userBun = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
            ".bun",
            "bin",
            "bun.exe");
        if (File.Exists(userBun)) return Path.GetFullPath(userBun);
        return null;
    }

    static string ReadVersion(string repo)
    {
        string json = File.ReadAllText(Path.Combine(repo, "package.json"));
        const string marker = "\"version\"";
        int at = json.IndexOf(marker, StringComparison.Ordinal);
        if (at < 0) return "1.0.0";
        int quote = json.IndexOf('"', at + marker.Length);
        int end = quote < 0 ? -1 : json.IndexOf('"', quote + 1);
        if (quote < 0 || end < 0) return "1.0.0";
        return json.Substring(quote + 1, end - quote - 1);
    }

    static void CreateShortcut(string shortcutPath, string exe, string repo)
    {
        Type shellType = Type.GetTypeFromProgID("WScript.Shell");
        if (shellType == null) throw new InvalidOperationException("WScript.Shell is unavailable.");
        object shell = Activator.CreateInstance(shellType);
        object shortcut = shellType.InvokeMember(
            "CreateShortcut",
            BindingFlags.InvokeMethod,
            null,
            shell,
            new object[] { shortcutPath });
        Type shortcutType = shortcut.GetType();
        SetProperty(shortcutType, shortcut, "TargetPath", exe);
        SetProperty(shortcutType, shortcut, "WorkingDirectory", repo);
        SetProperty(shortcutType, shortcut, "IconLocation", exe + ",0");
        SetProperty(shortcutType, shortcut, "Description", "Interactive AI coding assistant");
        SetProperty(shortcutType, shortcut, "WindowStyle", 1);
        shortcutType.InvokeMember("Save", BindingFlags.InvokeMethod, null, shortcut, null);
    }

    static void SetProperty(Type type, object target, string name, object value)
    {
        type.InvokeMember(name, BindingFlags.SetProperty, null, target, new object[] { value });
    }

    static void WriteUninstallKey(string repo, string exe)
    {
        using (RegistryKey key = Registry.CurrentUser.CreateSubKey(UninstallKey))
        {
            if (key == null) throw new InvalidOperationException("Could not write the Windows apps entry.");
            key.SetValue("DisplayName", AppName);
            key.SetValue("DisplayVersion", ReadVersion(repo));
            key.SetValue("Publisher", "claude-code-best");
            key.SetValue("InstallLocation", repo);
            key.SetValue("DisplayIcon", exe + ",0");
            key.SetValue("UninstallString", "\"" + exe + "\" --uninstall");
            key.SetValue("QuietUninstallString", "\"" + exe + "\" --uninstall");
            key.SetValue("InstallDate", DateTime.Now.ToString("yyyyMMdd"));
            key.SetValue("NoModify", 1, RegistryValueKind.DWord);
            key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
            long bytes = new FileInfo(exe).Length;
            key.SetValue("EstimatedSize", (int)Math.Max(1, bytes / 1024), RegistryValueKind.DWord);
        }
    }

    static void TrySetAppUserModelId(string shortcutPath)
    {
        try
        {
            Guid iid = typeof(IPropertyStore).GUID;
            IPropertyStore store;
            int hr = SHGetPropertyStoreFromParsingName(shortcutPath, IntPtr.Zero, 2, ref iid, out store);
            if (hr != 0 || store == null) return;
            try
            {
                PropertyKey key = new PropertyKey();
                key.FormatId = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3");
                key.PropertyId = 5;
                PropVariant value = new PropVariant();
                value.vt = 31;
                value.pointer = Marshal.StringToCoTaskMemUni(AppId);
                try
                {
                    store.SetValue(ref key, ref value);
                    store.Commit();
                }
                finally
                {
                    PropVariantClear(ref value);
                }
            }
            finally
            {
                Marshal.ReleaseComObject(store);
            }
        }
        catch (Exception)
        {
            // The shortcut still works without an explicit AppUserModelID.
        }
    }

    static void Pause()
    {
        Console.WriteLine("Press any key to close.");
        try { Console.ReadKey(true); }
        catch (InvalidOperationException) { }
    }

    static bool Is(string value, string expected)
    {
        return string.Equals(value, expected, StringComparison.OrdinalIgnoreCase);
    }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    static extern int SetCurrentProcessExplicitAppUserModelID(string appID);

    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    static extern int SHGetPropertyStoreFromParsingName(
        string path,
        IntPtr bindContext,
        uint flags,
        ref Guid iid,
        [MarshalAs(UnmanagedType.Interface)] out IPropertyStore store);

    [DllImport("shell32.dll")]
    static extern void SHChangeNotify(int eventId, uint flags, IntPtr item1, IntPtr item2);

    [DllImport("ole32.dll")]
    static extern int PropVariantClear(ref PropVariant value);

    [DllImport("kernel32.dll")]
    static extern bool SetConsoleOutputCP(uint codePage);

    [DllImport("kernel32.dll")]
    static extern bool SetConsoleCP(uint codePage);
}

[ComImport]
[Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IPropertyStore
{
    [PreserveSig] int GetCount(out uint count);
    [PreserveSig] int GetAt(uint index, out PropertyKey key);
    [PreserveSig] int GetValue(ref PropertyKey key, out PropVariant value);
    [PreserveSig] int SetValue(ref PropertyKey key, ref PropVariant value);
    [PreserveSig] int Commit();
}

[StructLayout(LayoutKind.Sequential, Pack = 4)]
struct PropertyKey
{
    public Guid FormatId;
    public uint PropertyId;
}

[StructLayout(LayoutKind.Explicit)]
struct PropVariant
{
    [FieldOffset(0)] public ushort vt;
    [FieldOffset(8)] public IntPtr pointer;
}
