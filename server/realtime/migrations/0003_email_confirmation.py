from django.db import migrations, models


class Migration(migrations.Migration):
    """Existing users count as confirmed (the default), so nobody is locked out."""

    dependencies = [
        ("realtime", "0002_initial"),
    ]

    operations = [
        migrations.AddField(
            model_name="user",
            name="email_confirmed",
            field=models.BooleanField(default=True),
        ),
        migrations.AddField(
            model_name="user",
            name="pending_email",
            field=models.EmailField(blank=True, max_length=254),
        ),
    ]
