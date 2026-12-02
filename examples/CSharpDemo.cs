using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;

// Modern C# demo: async task manager with records and pattern matching

public record TaskItem(string Name, bool Completed = false);

public class TaskManager
{
    private readonly List<TaskItem> _tasks = new();

    public void AddTask(string name)
    {
        _tasks.Add(new TaskItem(name));
        Console.WriteLine($"[+] Added: {name}");
    }

    public async Task CompleteTaskAsync(int index)
    {
        if (index < 0 || index >= _tasks.Count)
            throw new ArgumentOutOfRangeException(nameof(index));

        var task = _tasks[index];
        // Simulate work
        await Task.Delay(100);
        _tasks[index] = task with { Completed = true };
        Console.WriteLine($"[✓] Completed: {task.Name}");
    }

    public void ShowStatus()
    {
        var completed = _tasks.Count(t => t.Completed);
        var total = _tasks.Count;

        Console.WriteLine($"\n=== Status: {completed}/{total} completed ===");

        foreach (var task in _tasks)
        {
            // Pattern matching on record fields
            switch (task)
            {
                case { Completed: true }:
                    Console.WriteLine($"  ✓ {task.Name}");
                    break;
                default:
                    Console.WriteLine($"  ○ {task.Name}");
                    break;
            }
        }
    }

    public IEnumerable<TaskItem> GetPending() =>
        _tasks.Where(t => !t.Completed);
}

class Program
{
    static async Task Main(string[] args)
    {
        var manager = new TaskManager();

        // Add some tasks
        manager.AddTask("Buy groceries");
        manager.AddTask("Write report");
        manager.AddTask("Call dentist");

        // Complete a few (async)
        await manager.CompleteTaskAsync(0);
        await manager.CompleteTaskAsync(2);

        // Show status
        manager.ShowStatus();

        // LINQ query for pending tasks
        var pending = manager.GetPending().Select(t => t.Name).ToList();
        Console.WriteLine($"\nStill pending: {string.Join(", ", pending)}");
    }
}
