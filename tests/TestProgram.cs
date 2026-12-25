// Stands in for src/host/Program.cs, so the tests need no window.
using System;

namespace Peegify
{
    internal static class Program
    {
        public const string Version = "0.1.0";
        internal static void Log(Exception e) { Console.WriteLine(e); }
    }
}
