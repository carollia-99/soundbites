import unittest

from tools.backfill import reviewed_record


class BackfillTest(unittest.TestCase):
    def test_metadata_alone_does_not_verify_either_kind_of_false_match(self):
        for title, name in [
            ("Aaron Swartz, Reddit co-founder, commits suicide", "Aaron Swartz"),
            ("Interview with the HeyGen Avatar of Ryan Hoover", "Ryan Hoover"),
        ]:
            with self.subTest(title=title), self.assertRaisesRegex(ValueError, "Review"):
                reviewed_record({"title": title, "people": [name]})

    def test_only_positively_reviewed_people_get_links(self):
        reviews = {
            "Guest": {"appears": True, "evidence": "Answers the host at 00:42."},
            "Subject": {"appears": False, "evidence": "Only discussed by the guest."},
        }
        record = {"people": list(reviews), "appearance_reviews": reviews}
        self.assertEqual(reviewed_record(record)["people"], ["Guest"])
        with self.assertRaisesRegex(ValueError, "No actual appearances"):
            reviewed_record({"appearance_reviews": {"Subject": reviews["Subject"]}})
