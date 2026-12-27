using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;
using System.Reflection;
[assembly:AssemblyTitle("听音")]
[assembly:AssemblyProduct("听音")]
[assembly:AssemblyDescription("Windows 离线英语词汇学习")]
[assembly:AssemblyVersion("1.2.0.0")]
[assembly:AssemblyFileVersion("1.2.0.0")]
[assembly:AssemblyInformationalVersion("1.2.0-preview")]
class TingYin {
    [STAThread]
    static int Main(string[] args) {
        bool test = args.Length == 1 && args[0] == "--check";
        try {
            string here = AppDomain.CurrentDomain.BaseDirectory;
            string root = Directory.Exists(Path.Combine(here,"app")) ? Path.Combine(here,"app") : here;
            string python = Path.Combine(root,@"python\pythonw.exe");
            if (!File.Exists(python) || !File.Exists(Path.Combine(root,"server.py")) ||
                !File.Exists(Path.Combine(root,@"ui\index.html"))) {
                if (!test) MessageBox.Show("请先完整解压听音文件夹，再从该文件夹中双击「听音.exe」。","听音",MessageBoxButtons.OK,MessageBoxIcon.Information);
                return 3;
            }
            var info = new ProcessStartInfo(python,"-B -X utf8 server.py" + (test ? " --check":""));
            info.WorkingDirectory = root;
            info.UseShellExecute = false;
            info.CreateNoWindow = true;
            var p = Process.Start(info);
            if (p==null) throw new IOException();
            if (test) { p.WaitForExit(); return p.ExitCode; }
            return 0;
        } catch (Exception) {
            if (!test) MessageBox.Show("听音无法启动。请确认解压完整，并检查本地文件访问权限。","听音",MessageBoxButtons.OK,MessageBoxIcon.Error);
            return 2;
        }
    }
}
